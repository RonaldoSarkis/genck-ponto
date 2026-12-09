import { randomInt } from 'node:crypto';

/**
 * Política de senha (NIST SP 800-63B e OWASP ASVS 2.1):
 * - mínimo de 12 caracteres e máximo de 128 (frases-senha são bem-vindas);
 * - sem regras de composição obrigatórias (elas levam a senhas previsíveis);
 * - bloqueia senhas comuns, sequências, repetições e senhas que contenham o nome ou o e-mail.
 * A checagem em bases de senhas vazadas (ex.: Have I Been Pwned) exige enviar dados a um serviço
 * externo e por isso não é feita sem autorização.
 */
export const SENHA_MIN = 12;
export const SENHA_MAX = 128;

// Lista curta de senhas e radicais mais usados no Brasil e no mundo (comparação sem acento e minúscula).
const COMUNS = [
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345678910', '123123', '111111', '000000', '654321',
  'password', 'senha', 'senha123', 'minhasenha', 'mudar123', 'trocar', 'admin', 'administrador', 'qwerty', 'qwertyuiop',
  'asdfgh', 'asdfghjkl', 'zxcvbnm', 'abc123', 'abcdef', 'iloveyou', 'teamo', 'brasil', 'flamengo', 'corinthians',
  'palmeiras', 'saopaulo', 'vasco', 'gremio', 'cruzeiro', 'santos', 'botafogo', 'fluminense', 'internacional', 'jesus',
  'deus', 'deusefiel', 'familia', 'amor', 'princesa', 'gabriel', 'futebol', 'welcome', 'bemvindo', 'letmein',
  'monkey', 'dragon', 'master', 'sunshine', 'football', 'baseball', 'superman', 'batman', 'trustno1', 'starwars',
  'genck', 'genckponto', 'genck123', 'ponto', 'pontoeletronico', 'relogio', 'empresa', 'trabalho', 'teste', 'test',
];

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function sequencia(s: string) {
  const t = normalizar(s).replace(/[^a-z0-9]/g, '');
  if (t.length < 6) return false;
  const passos = new Set<number>();
  for (let i = 1; i < t.length; i++) passos.add(t.charCodeAt(i) - t.charCodeAt(i - 1));
  return passos.size === 1 && [...passos].every((p) => Math.abs(p) <= 1);
}

export interface ContextoSenha {
  email?: string;
  nome?: string;
}

/** Devolve a lista de problemas da senha (vazia = aceita). */
export function problemasDaSenha(senha: string, ctx: ContextoSenha = {}): string[] {
  const erros: string[] = [];
  if (senha.length < SENHA_MIN) erros.push(`Use pelo menos ${SENHA_MIN} caracteres. Uma frase curta é fácil de lembrar e difícil de adivinhar.`);
  if (senha.length > SENHA_MAX) erros.push(`Use no máximo ${SENHA_MAX} caracteres.`);
  if (senha.trim() !== senha) erros.push('Não comece nem termine a senha com espaço.');

  const n = normalizar(senha);
  const compacta = n.replace(/[^a-z0-9]/g, '');
  // Tira números do começo e do fim sem expressão regular (evita lentidão com entradas longas).
  let ini = 0;
  let fim = compacta.length;
  while (ini < fim && compacta[ini] >= '0' && compacta[ini] <= '9') ini++;
  while (fim > ini && compacta[fim - 1] >= '0' && compacta[fim - 1] <= '9') fim--;
  const semNumeros = compacta.slice(ini, fim);
  if (new Set(n).size <= 3) erros.push('A senha repete poucos caracteres. Use algo menos previsível.');
  if (sequencia(senha)) erros.push('Evite sequências como 123456 ou abcdef.');
  // Tira todos os radicais comuns; se sobrar quase nada (ou só números), a senha é previsível.
  const resto = [...COMUNS].sort((a, b) => b.length - a.length).filter((c) => c.length >= 5).reduce((r, c) => r.replaceAll(c, ''), compacta);
  if (COMUNS.includes(compacta) || COMUNS.includes(semNumeros) || (resto !== compacta && /^\d{0,6}$|^.{0,3}$/.test(resto))) {
    erros.push('Essa senha é muito comum. Escolha outra.');
  }

  const partes = [
    ...(ctx.email ? normalizar(ctx.email.split('@')[0]).split(/[^a-z0-9]+/) : []),
    ...(ctx.nome ? normalizar(ctx.nome).split(/\s+/) : []),
  ].filter((p) => p.length >= 4);
  if (partes.some((p) => compacta.includes(p.replace(/[^a-z0-9]/g, '')))) erros.push('Não use seu nome ou seu e-mail na senha.');
  return erros;
}

// Sem caracteres que se confundem (0/O, 1/l/I) para a senha provisória ser ditada sem erro.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** Senha provisória aleatória (gerador criptográfico), em 4 blocos: ~95 bits de entropia. */
export function senhaProvisoria() {
  const bloco = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  return [bloco(), bloco(), bloco(), bloco()].join('-');
}
