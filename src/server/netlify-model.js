import { handleModel } from './api.js'

export function netlifyModel(request, context, path, fallback) {
  const { MODEL_API_KEY, MODEL_HOURLY_LIMIT, MODEL_ID } = process.env
  if (!MODEL_API_KEY?.trim()) return fallback(request)
  return handleModel(request, { MODEL_API_KEY, MODEL_HOURLY_LIMIT, MODEL_ID, MODEL_PROVIDER: 'deepseek' },
    { path, clientIp: context?.ip || 'netlify' })
}
