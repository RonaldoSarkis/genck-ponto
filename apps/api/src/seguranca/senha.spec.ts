import { describe, expect, it } from 'vitest';
import { problemasDaSenha, senhaProvisoria } from './senha';

describe('política de senha', () => {
  it('aceita frase-senha longa', () => {
    expect(problemasDaSenha('cafe com pao na padaria', { email: 'ana@empresa.com', nome: 'Ana Souza' })).toEqual([]);
  });
  it('recusa senha curta', () => {
    expect(problemasDaSenha('Abc!2345').length).toBeGreaterThan(0);
  });
  it('recusa senhas comuns, mesmo com números no fim', () => {
    expect(problemasDaSenha('flamengo2024!!')).toContain('Essa senha é muito comum. Escolha outra.');
    expect(problemasDaSenha('123456789012').length).toBeGreaterThan(0);
    expect(problemasDaSenha('Senha123Senha123').length).toBeGreaterThan(0);
  });
  it('recusa repetição e sequência', () => {
    expect(problemasDaSenha('aaaaaaaaaaaa').length).toBeGreaterThan(0);
    expect(problemasDaSenha('abcdefghijklmn').length).toBeGreaterThan(0);
  });
  it('recusa nome ou e-mail na senha', () => {
    expect(problemasDaSenha('souza-maravilhosa-9', { email: 'ana.souza@x.com' })).toContain('Não use seu nome ou seu e-mail na senha.');
    expect(problemasDaSenha('Joaquim nao esquece', { nome: 'Joaquim Silva' })).toContain('Não use seu nome ou seu e-mail na senha.');
  });
  it('gera senha provisória forte e diferente a cada vez', () => {
    const a = senhaProvisoria();
    expect(a).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    expect(problemasDaSenha(a)).toEqual([]);
    expect(senhaProvisoria()).not.toBe(a);
  });
});
