export const optionalWebServices = [
  { id: 'x', name: 'X' },
  { id: 'instagram', name: 'Instagram' },
  { id: 'facebook', name: 'Facebook' },
] as const

export type OptionalWebService = typeof optionalWebServices[number]['id']

export function sanitizeWebServices(value: unknown): OptionalWebService[] {
  if (!Array.isArray(value)) return optionalWebServices.map((service) => service.id)
  return optionalWebServices.filter((service) => value.includes(service.id)).map((service) => service.id)
}
