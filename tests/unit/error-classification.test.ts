import { describe, expect, it } from 'vitest';
import { classifyFailure, failureKey } from '../../src/core/errors';

/**
 * One failure, one answer.
 *
 * The member profile used to answer «حصلت مشكلة مش معروفة» to all of these, so a link with a mistyped id, a member
 * that does not exist, a dropped connection and a refused permission read the same. These cases are the ones a person
 * actually meets, each with the error the server really returns for it.
 */
describe('classifyFailure', () => {
  it('a refused permission is the server saying no, whatever else the message says', () => {
    expect(classifyFailure({ code: '42501', message: 'permission denied for function member_for_edit' })).toBe('forbidden');
    expect(classifyFailure({ code: 'PGRST301', message: 'new row violates row-level security policy' })).toBe('forbidden');
  });

  it('an identifier that is not a uuid is the link, not the network', () => {
    expect(classifyFailure({ code: '22P02', message: 'invalid input syntax for type uuid: "abc"' })).toBe('invalid_identifier');
  });

  it('a row that is not there is not found', () => {
    expect(classifyFailure({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' })).toBe('not_found');
    expect(classifyFailure({ code: '02000', message: 'no rows' })).toBe('not_found');
  });

  it('a request that never reached the server is a network failure', () => {
    expect(classifyFailure({ message: 'TypeError: Failed to fetch' })).toBe('network');
    expect(classifyFailure({ message: 'NetworkError when attempting to fetch resource.' })).toBe('network');
    expect(classifyFailure({ code: '08006', message: 'connection failure' })).toBe('network');
  });

  it('anything else stays unknown, which is the only honest answer left', () => {
    expect(classifyFailure(null)).toBe('unknown');
    expect(classifyFailure({ code: 'XX000', message: 'internal error' })).toBe('unknown');
  });

  it('the message key is the namespace and the reason, in one vocabulary', () => {
    expect(failureKey('members.form.errors', 'invalid_identifier')).toBe('members.form.errors.invalid_identifier');
  });
});
