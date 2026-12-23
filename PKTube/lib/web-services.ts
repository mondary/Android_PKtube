export const optionalWebServices = [
  { id: 'x', name: 'X' },
  { id: 'instagram', name: 'Instagram' },
  { id: 'facebook', name: 'Facebook' },
] as const

export type OptionalWebService = typeof optionalWebServices[number]['id']

export function sanitizeWebServices(value: unknown): OptionalWebService[] {
  // Social networks are opt-in: hidden until enabled in Settings.
  if (!Array.isArray(value)) return []
  return optionalWebServices.filter((service) => value.includes(service.id)).map((service) => service.id)
}
