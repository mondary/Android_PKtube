import { describe, expect, test } from 'bun:test'
import { sanitizeWebServices } from './web-services'

describe('floating menu services', () => {
  test('hides the social services by default', () => {
    expect(sanitizeWebServices(undefined)).toEqual([])
  })
  test('keeps an empty selection and ignores invalid or duplicate values', () => {
    expect(sanitizeWebServices([])).toEqual([])
    expect(sanitizeWebServices(['facebook', 'unknown', 'facebook'])).toEqual(['facebook'])
  })
})
