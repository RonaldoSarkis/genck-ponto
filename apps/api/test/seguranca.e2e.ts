import { describe, expect, it } from 'vitest';
import { codigoTotp, passoAtual } from '../src/seguranca/totp';
import { PrismaClient } from '@prisma/client';
import { entrar, ORIGEM, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let recuperacao: string[] = [];

/** Login do admin já com MFA ativo, usando um código de recuperação ainda não usado. */
async function tokenAdmin(indice: number) {
  const r = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
  const ok = await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r.corpo.desafio, codigo: recuperacao[indice] } });
  if (ok.status !== 200) throw new Error('login admin falhou');
  return ok.corpo.token as string;
}

describe('cabeçalhos e configuração HTTP', () => {
  it('envia cabeçalhos de segurança e esconde a tecnologia do servidor', async () => {
    const r = await req('GET', '/auth/me');
    expect(r.cabecalhos.get('strict-transport-security')).toContain('max-age=31536000');
    expect(r.cabecalhos.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.cabecalhos.get('x-content-type-options')).toBe('nosniff');
    expect(r.cabecalhos.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(r.cabecalhos.get('cache-control')).toBe('no-store');
    expect(r.cabecalhos.get('x-powered-by')).toBeNull();
  });

  it('CORS não libera origens desconhecidas', async () => {
    const r = await fetch('http://localhost:3100/api/auth/me', { headers: { Origin: 'https://site-malicioso.com' } });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('autenticação', () => {
  it('exige token em rotas protegidas', async () => {
    expect((await req('GET', '/colaboradores')).status).toBe(401);
    expect((await req('GET', '/colaboradores', { token: 'abc.def.ghi' })).status).toBe(401);
  });

  it('não revela se o e-mail existe', async () => {
    const a = await req('POST', '/auth/login', { corpo: { email: 'naoexiste@genck.local', senha: 'x' } });
    const b = await req('POST', '/auth/login', { corpo: { email: 'colaborador@genck.local', senha: 'errada' } });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.corpo.message).toBe(b.corpo.message);
  });

  it('bloqueia a conta após 5 senhas erradas, mesmo com a senha certa depois', async () => {
    for (let i = 0; i < 5; i++) await req('POST', '/auth/login', { corpo: { email: 'admin@outro.local', senha: `errada${i}` } });
    const r = await req('POST', '/auth/login', { corpo: { email: 'admin@outro.local', senha: SENHA } });
    expect(r.status).toBe(401);
  });

  it('o token de renovação fica só em cookie httpOnly, SameSite=Strict', async () => {
    const r = await req('POST', '/auth/login', { corpo: { email: 'colaborador@genck.local', senha: SENHA } });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.corpo)).not.toMatch(/renovacao|refresh/i);
    const sc = r.cabecalhos.get('set-cookie')!;
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Strict/i);
    expect(sc).toMatch(/Path=\/api\/auth/i);
  });

  it('renovação exige cabeçalho anti-CSRF e origem permitida', async () => {
    const { cookie } = await entrar('colaborador@genck.local');
    expect((await req('POST', '/auth/renovar', { cookie })).status).toBe(403);
    expect((await req('POST', '/auth/renovar', { cookie, csrf: true, origem: 'https://site-malicioso.com' })).status).toBe(403);
    expect((await req('POST', '/auth/renovar', { cookie, csrf: true, origem: ORIGEM })).status).toBe(200);
  });

  it('rotaciona o token e detecta reutilização (roubo), encerrando todas as sessões', async () => {
    const { cookie, token } = await entrar('colaborador@genck.local');
    const r1 = await req('POST', '/auth/renovar', { cookie, csrf: true });
    expect(r1.status).toBe(200);
    expect(r1.cookie).not.toBe(cookie);
    // reutiliza o cookie antigo
    expect((await req('POST', '/auth/renovar', { cookie, csrf: true })).status).toBe(401);
    // a sessão nova também foi encerrada
    expect((await req('POST', '/auth/renovar', { cookie: r1.cookie, csrf: true })).status).toBe(401);
    expect((await req('GET', '/cartao-ponto/meu?inicio=2026-11-01&fim=2026-11-02', { token: r1.corpo.token })).status).toBe(401);
    expect((await req('GET', '/cartao-ponto/meu?inicio=2026-11-01&fim=2026-11-02', { token })).status).toBe(401);
  });

  it('sair invalida a sessão na hora', async () => {
    const { cookie, token } = await entrar('colaborador@genck.local');
    expect((await req('POST', '/auth/sair', { cookie, csrf: true })).status).toBe(204);
    expect((await req('GET', '/cartao-ponto/meu?inicio=2026-11-01&fim=2026-11-02', { token })).status).toBe(401);
  });
});

describe('MFA para gestores', () => {
  let segredo: string;

  it('administrador sem MFA só consegue configurar o MFA', async () => {
    const r = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
    expect(r.corpo.usuario.mfaPendente).toBe(true);
    const bloqueado = await req('GET', '/colaboradores', { token: r.corpo.token });
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.corpo.codigo).toBe('MFA_OBRIGATORIO');
  });

  it('ativa o MFA e passa a exigir o código no login', async () => {
    const s = await entrar('admin@genck.local');
    segredo = s.segredo!;
    recuperacao = s.recuperacao!;
    expect(recuperacao).toHaveLength(8);
    expect((await req('GET', '/colaboradores', { token: s.token })).status).toBe(200);

    const r = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
    expect(r.corpo).toEqual({ mfaNecessario: true, desafio: expect.any(String) });
    expect(r.cabecalhos.get('set-cookie')).toBeNull();
    const errado = await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r.corpo.desafio, codigo: '000000' } });
    expect(errado.status).toBe(401);
    // Passo calculado uma vez só: se a janela de 30 s virar no meio do teste, o código continua o mesmo.
    const passo = passoAtual() + 1;
    const certo = await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r.corpo.desafio, codigo: codigoTotp(segredo, passo) } });
    expect(certo.status).toBe(200);
    // o mesmo código não vale duas vezes
    const r2 = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
    const repetido = await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r2.corpo.desafio, codigo: codigoTotp(segredo, passo) } });
    expect(repetido.status).toBe(401);
  });

  it('código de recuperação funciona uma única vez', async () => {
    const r = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
    expect((await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r.corpo.desafio, codigo: recuperacao[0] } })).status).toBe(200);
    const r2 = await req('POST', '/auth/login', { corpo: { email: 'admin@genck.local', senha: SENHA } });
    expect((await req('POST', '/auth/mfa/verificar', { corpo: { desafio: r2.corpo.desafio, codigo: recuperacao[0] } })).status).toBe(401);
  });

  it('segredo do MFA fica cifrado no banco', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
    await prisma.$disconnect();
    expect(u.mfaSegredoCifrado).toMatch(/^v1\./);
    expect(u.mfaSegredoCifrado).not.toContain(segredo);
    expect(u.senhaHash).toMatch(/^\$argon2id\$/);
    expect(u.mfaCodigosRecuperacao.join()).not.toContain(recuperacao[1]);
  });
});

describe('autorização e isolamento entre clientes', () => {
  it('colaborador não acessa funções de gestão', async () => {
    const { token } = await entrar('colaborador@genck.local');
    for (const rota of ['/colaboradores', '/empresas', '/dashboard', '/horarios', '/seguranca/eventos']) {
      expect((await req('GET', rota, { token })).status).toBe(403);
    }
  });

  it('cliente A não enxerga nem altera dados do cliente B', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const deB = await prisma.colaborador.findFirstOrThrow({ where: { nome: 'Pessoa de Outro Cliente' } });
    await prisma.$disconnect();
    const token = await tokenAdmin(1);

    const lista = await req('GET', '/colaboradores', { token });
    expect(lista.status).toBe(200);
    expect(lista.corpo.map((c: { nome: string }) => c.nome)).not.toContain('Pessoa de Outro Cliente');
    expect((await req('GET', `/colaboradores/${deB.id}`, { token })).status).toBe(404);
    expect((await req('PATCH', `/colaboradores/${deB.id}`, { token, corpo: { nome: 'Alterado' } })).status).toBe(404);
    expect((await req('GET', `/cartao-ponto/${deB.id}?inicio=2026-11-01&fim=2026-11-02`, { token })).status).toBe(404);
    expect((await req('GET', `/marcacoes/integridade/${deB.empresaId}`, { token })).status).toBe(404);
    expect((await req('POST', '/colaboradores', { token, corpo: { empresaId: deB.empresaId, nome: 'Intruso', cpf: '52998224725', admissao: '2026-01-01' } })).status).toBe(404);
  });
});

describe('validação de entrada', () => {
  it('rejeita identificadores malformados, tentativa de SQL injection e corpo gigante', async () => {
    const token = await tokenAdmin(2);
    expect((await req('GET', "/colaboradores/1'%20OR%20'1'='1", { token })).status).toBe(400);
    const sqli = await req('GET', `/colaboradores?busca=${encodeURIComponent("' OR 'a'='a'; DROP TABLE colaboradores; --")}`, { token });
    expect(sqli.status).toBe(200);
    expect(sqli.corpo).toEqual([]);
    expect((await req('GET', '/colaboradores', { token })).corpo.length).toBeGreaterThan(0); // tabela intacta
    const grande = await req('POST', '/empresas', { token, corpo: { razaoSocial: 'x'.repeat(200_000), cnpj: '11222333000181' } });
    expect(grande.status).toBe(413);
  });

  it('texto com HTML/script é guardado como texto, nunca executado (o painel escapa na exibição)', async () => {
    const token = await tokenAdmin(3);
    const r = await req('POST', '/horarios', {
      token,
      corpo: { nome: '<script>alert(1)</script>', toleranciaMinutos: 10, dias: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ diaSemana: d, folga: true })) },
    });
    expect(r.status).toBe(201);
    expect(r.cabecalhos.get('content-type')).toContain('application/json');
  });
});

describe('integridade dos registros', () => {
  it('marcações, auditoria e eventos de segurança não podem ser alterados nem apagados no banco', async () => {
    const { token } = await entrar('colaborador@genck.local');
    const m = await req('POST', '/marcacoes/registrar', { token, corpo: { origem: 'WEB' } });
    expect(m.status).toBe(201);
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    await expect(prisma.marcacao.update({ where: { id: m.corpo.marcacao.id }, data: { nsr: 999 } })).rejects.toThrow(/imutáveis/);
    await expect(prisma.marcacao.delete({ where: { id: m.corpo.marcacao.id } })).rejects.toThrow(/imutáveis/);
    await expect(prisma.eventoSeguranca.deleteMany({})).rejects.toThrow(/não podem ser alterados/);
    await expect(prisma.auditoria.updateMany({ data: { acao: 'x' } })).rejects.toThrow(/não podem ser alterados/);
    await prisma.$disconnect();
  });

  it('eventos de segurança ficam registrados sem dados sensíveis', async () => {
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    const tipos = (await prisma.eventoSeguranca.groupBy({ by: ['tipo'] })).map((t) => t.tipo);
    const todos = JSON.stringify(await prisma.eventoSeguranca.findMany());
    await prisma.$disconnect();
    expect(tipos).toEqual(expect.arrayContaining(['LOGIN_OK', 'LOGIN_FALHOU', 'CONTA_BLOQUEADA', 'MFA_FALHOU', 'MFA_ATIVADO', 'SESSAO_REUTILIZADA', 'CSRF_BLOQUEADO', 'ACESSO_NEGADO']));
    expect(todos).not.toContain(SENHA);
    expect(todos).not.toMatch(/errada\d/);
  });
});
