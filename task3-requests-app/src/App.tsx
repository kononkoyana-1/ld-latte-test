import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { CATEGORIES, STATUSES, configured, ruError, supabase, type Request } from './supabase'

type Msg = { text: string; error: boolean } | null

function Message({ msg }: { msg: Msg }) {
  if (!msg) return null
  return <p className={msg.error ? 'msg error' : 'msg ok'} role={msg.error ? 'alert' : 'status'}>{msg.text}</p>
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  // Экраны через состояние: undefined — список, null — новая заявка, Request — редактирование.
  const [editing, setEditing] = useState<Request | null | undefined>(undefined)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (!s) setEditing(undefined)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (!configured) {
    return (
      <main className="container">
        <p className="msg error">Не заданы VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY. Скопируйте .env.example в .env и заполните.</p>
      </main>
    )
  }
  if (loading) return <main className="container"><p>Загрузка…</p></main>
  if (!session) return <Auth />

  return (
    <>
      <header className="header">
        <strong>Заявки на автоматизацию</strong>
        <span className="user">
          <span className="email">{session.user.email}</span>
          <button className="link" onClick={() => supabase.auth.signOut()}>Выйти</button>
        </span>
      </header>
      <main className="container">
        {editing === undefined
          ? <List onOpen={setEditing} />
          : <RequestForm key={editing?.id ?? 'new'} request={editing} onBack={() => setEditing(undefined)} />}
      </main>
    </>
  )
}

function Auth() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setMsg(null)
    const creds = { email: email.trim(), password }
    const { data, error } = mode === 'login'
      ? await supabase.auth.signInWithPassword(creds)
      : await supabase.auth.signUp(creds)
    setBusy(false)
    if (error) setMsg({ text: ruError(error), error: true })
    else if (!data.session) setMsg({ text: 'Регистрация почти готова: подтвердите email по ссылке из письма, затем войдите.', error: false })
  }

  const login = mode === 'login'
  return (
    <main className="container narrow">
      <h1>{login ? 'Вход' : 'Регистрация'}</h1>
      <form className="card" onSubmit={submit}>
        <label>Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>Пароль
          <input type="password" required minLength={6} autoComplete={login ? 'current-password' : 'new-password'}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button disabled={busy}>{busy ? 'Подождите…' : login ? 'Войти' : 'Зарегистрироваться'}</button>
        <Message msg={msg} />
      </form>
      <p className="center">
        {login ? 'Нет аккаунта? ' : 'Уже есть аккаунт? '}
        <button className="link" onClick={() => { setMode(login ? 'register' : 'login'); setMsg(null) }}>
          {login ? 'Зарегистрироваться' : 'Войти'}
        </button>
      </p>
    </main>
  )
}

function List({ onOpen }: { onOpen: (r: Request | null) => void }) {
  const [items, setItems] = useState<Request[] | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')

  useEffect(() => {
    supabase.from('requests').select('*').order('created_at', { ascending: false })
      .then(({ data, error }) => (error ? setError(ruError(error)) : setItems(data as Request[])))
  }, [])

  const q = query.trim().toLowerCase()
  const shown = (items ?? []).filter((r) => r.title.toLowerCase().includes(q) && (!status || r.status === status))

  return (
    <>
      <div className="toolbar">
        <h1>Мои заявки</h1>
        <button onClick={() => onOpen(null)}>+ Новая заявка</button>
      </div>
      <div className="filters">
        <input type="search" placeholder="Поиск по названию" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Фильтр по статусу">
          <option value="">Все статусы</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {error && <p className="msg error">{error}</p>}
      {!items && !error && <p>Загрузка…</p>}
      {items && shown.length === 0 && <p className="muted">{items.length ? 'Ничего не найдено.' : 'Заявок пока нет.'}</p>}
      <ul className="list">
        {shown.map((r) => (
          <li key={r.id}>
            <button className="item" onClick={() => onOpen(r)}>
              <span className="title">{r.title}</span>
              <span className="meta">{r.category} · {new Date(r.created_at).toLocaleDateString('ru-RU')}</span>
              <span className={`badge s${STATUSES.indexOf(r.status)}`}>{r.status}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function RequestForm({ request, onBack }: { request: Request | null; onBack: () => void }) {
  // id создаётся один раз на форму: повторная отправка той же заявки не создаст дубль (сработает 23505).
  const [id] = useState(() => request?.id ?? crypto.randomUUID())
  const [isNew, setIsNew] = useState(!request)
  const [title, setTitle] = useState(request?.title ?? '')
  const [description, setDescription] = useState(request?.description ?? '')
  const [category, setCategory] = useState<string>(request?.category ?? '')
  const [status, setStatus] = useState<string>(request?.status ?? 'Новая')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<Msg>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const fields = { title: title.trim(), description: description.trim(), category }
    if (!fields.title || !fields.description || !fields.category) {
      setMsg({ text: 'Заполните все поля.', error: true })
      return
    }
    setBusy(true)
    setMsg(null)
    let error
    if (isNew) {
      ;({ error } = await supabase.from('requests').insert({ id, ...fields }))
      if (error?.code === '23505') error = null // заявка с этим id уже сохранена — повтор, считаем успехом
    } else {
      const res = await supabase.from('requests').update({ ...fields, status }).eq('id', id).select('id')
      error = res.error ?? (res.data?.length ? null : { message: '', code: '42501' })
    }
    setBusy(false)
    if (error) return setMsg({ text: ruError(error), error: true })
    setIsNew(false)
    setMsg({ text: 'Сохранено', error: false })
  }

  return (
    <>
      <div className="toolbar">
        <h1>{isNew ? 'Новая заявка' : 'Заявка'}</h1>
        <button className="secondary" onClick={onBack}>← К списку</button>
      </div>
      <form className="card" onSubmit={save}>
        <label>Название
          <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>Описание
          <textarea required rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>Категория
          <select required value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="" disabled>Выберите категорию</option>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        {!isNew && (
          <label>Статус
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
        )}
        <button disabled={busy}>{busy ? 'Сохранение…' : 'Сохранить'}</button>
        <Message msg={msg} />
      </form>
    </>
  )
}
