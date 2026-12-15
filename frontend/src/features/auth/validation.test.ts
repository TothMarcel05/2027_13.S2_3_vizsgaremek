import { describe, expect, it } from 'vitest'
import * as check from './validation'

describe('form validation', () => {
  it('accepts a plausible email and rejects others', () => {
    expect(check.email('ada@example.test')).toBeNull()
    for (const bad of ['', 'ada', 'ada@', '@example.test', 'a da@example.test']) expect(check.email(bad)).not.toBeNull()
  })

  it('applies RegisterDto lengths', () => {
    expect(check.username('abcd')).not.toBeNull()
    expect(check.username('abcde')).toBeNull()
    expect(check.username('a'.repeat(31))).not.toBeNull()
    expect(check.username('Árvíz.tűrő-fúró_1')).toBeNull()
    for (const bad of ['ab cde', 'user*name', 'user@name', '<user>', '.abcde', 'abcde-']) expect(check.username(bad)).not.toBeNull()
    expect(check.usernameChars('ab ')).not.toBeNull()
    expect(check.usernameChars('ab')).toBeNull()
    expect(check.registerPassword('')).not.toBeNull()
    expect(check.registerPassword('12345')).toBeNull()
    expect(check.registerEmail(`${'a'.repeat(95)}@x.io`)).toBeNull() // exactly 100
    expect(check.registerEmail(`${'a'.repeat(96)}@x.io`)).not.toBeNull()
  })

  it('requires 8–100 characters for a new password', () => {
    expect(check.newPassword('1234567')).not.toBeNull()
    expect(check.newPassword('12345678')).toBeNull()
    expect(check.newPassword('x'.repeat(101))).not.toBeNull()
  })

  it('compares the repeated password', () => {
    expect(check.matches('secret12', 'secret12')).toBeNull()
    expect(check.matches('secret12', 'secret13')).not.toBeNull()
  })

  it('allows only https or the own uploaded avatar', () => {
    expect(check.avatarUrl('')).toBeNull()
    expect(check.avatarUrl('https://cdn.example.test/a.png')).toBeNull()
    expect(check.avatarUrl('/api/users/2f1c8a4e-1d2b-4c3d-9e8f-0a1b2c3d4e5f/avatar?v=3')).toBeNull()
    expect(check.avatarUrl('http://cdn.example.test/a.png')).not.toBeNull()
    expect(check.avatarUrl('javascript:alert(1)')).not.toBeNull()
  })

  it('normalizes recovery codes', () => {
    expect(check.normalizeRecoveryCode(' abcd2345 ')).toBe('ABCD-2345')
    expect(check.normalizeRecoveryCode('ABCD-2345')).toBe('ABCD-2345')
    expect(check.normalizeRecoveryCode('ABC-2345')).toBeNull()
  })

  it('assertValid throws the first failure', () => {
    expect(() => check.assertValid(null, 'first', 'second')).toThrow('first')
    expect(() => check.assertValid(null, null)).not.toThrow()
  })
})
