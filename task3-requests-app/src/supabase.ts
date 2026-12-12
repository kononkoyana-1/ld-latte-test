import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && key)
// Заглушки нужны только чтобы createClient не упал: при !configured приложение показывает ошибку настройки.
export const supabase = createClient(url || 'http://localhost', key || 'missing')

export const CATEGORIES = ['Бот', 'Интеграция', 'Отчёт', 'Другое'] as const
export const STATUSES = ['Новая', 'В работе', 'Завершена'] as const

export type Request = {
  id: string
  title: string
  description: string
  category: (typeof CATEGORIES)[number]
  status: (typeof STATUSES)[number]
  created_at: string
  updated_at: string
}

export function ruError(e: { message?: string; code?: string }): string {
  const m = e.message ?? ''
  if (/Invalid login credentials/i.test(m)) return 'Неверный email или пароль.'
  if (/already registered|already exists/i.test(m)) return 'Пользователь с таким email уже зарегистрирован.'
  if (/Email not confirmed/i.test(m)) return 'Email не подтверждён. Откройте письмо от Supabase и перейдите по ссылке.'
  if (/Password should be at least/i.test(m)) return 'Пароль слишком короткий: нужно минимум 6 символов.'
  if (/invalid format|valid email/i.test(m)) return 'Некорректный email.'
  if (/rate limit|too many/i.test(m)) return 'Слишком много попыток. Подождите минуту и повторите.'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Нет связи с сервером. Проверьте интернет и повторите.'
  if (/Invalid API key|No API key/i.test(m)) return 'Неверный ключ Supabase: проверьте VITE_SUPABASE_ANON_KEY в настройках Vercel и сделайте Redeploy.'
  if (/requested path is invalid|Invalid path/i.test(m)) return 'Неверный адрес Supabase: VITE_SUPABASE_URL должен иметь вид https://<ref>.supabase.co без пути на конце.'
  if (/sending confirmation|email_address_not_authorized|not authorized/i.test(m)) return 'Supabase не смог отправить письмо подтверждения. Проверьте настройки почты (SMTP) в Supabase.'
  if (/JWT/i.test(m)) return 'Сессия истекла. Выйдите и войдите снова.'
  if (e.code === '23514' || e.code === '23502') return 'Проверьте поля: все обязательны, категория и статус выбираются из списка.'
  if (e.code === '42501') return 'Нет прав на это действие.'
  return 'Не удалось выполнить действие. Попробуйте ещё раз.' + (m ? ` (${m})` : '')
}
