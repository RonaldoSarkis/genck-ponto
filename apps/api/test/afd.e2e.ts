import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { beforeAll, describe, expect, it } from 'vitest';
import { gerarAfd671 } from '../src/afd/exemplo';
import { BASE, entrar, req, SENHA } from './cliente';

const URL_BANCO = process.env.URL_BANCO_TESTE!;
let token: string;
let empresaId: string;
let equipamentoId: string;

async function enviar(equip: string, conteudo: string | Buffer, nome = 'AFD_teste.txt', t = token) {
  const r = await fetch(`${BASE}/afd/importar/${equip}?nome=${encodeURIComponent(nome)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/octet-stream' },
    body: typeof conteudo === 'string' ? Buffer.from(conteudo, 'latin1') : conteudo,
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

const dia = (d: number, hhmm: string) => new Date(`2026-11-${String(d).padStart(2, '0')}T${hhmm}:00-03:00`);

beforeAll(async () => {
  const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
  const base = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@genck.local' } });
  await prisma.usuario.create({ data: { clienteId: base.clienteId, nome: 'Admin AFD', email: 'admin.afd@genck.local', perfil: 'ADMIN', senhaHash: await argon2.hash(SENHA) } });
  empresaId = (await prisma.empresa.findFirstOrThrow({ where: { clienteId: base.clienteId, cnpj: '11222333000181' } })).id;
  await prisma.$disconnect();
  token = (await entrar('admin.afd@genck.local')).token;
});

describe('feriados', () => {
  it('inclui feriados nacionais sem duplicar e permite cadastrar e excluir', async () => {
    const a = await req('POST', '/feriados/nacionais', { token, corpo: { ano: 2027 } });
    expect(a.corpo.incluidos).toBe(10);
    expect((await req('POST', '/feriados/nacionais', { token, corpo: { ano: 2027 } })).corpo.incluidos).toBe(0);
    const novo = await req('POST', '/feriados', { token, corpo: { data: '2027-01-25', descricao: 'Aniversário de São Paulo' } });
    expect(novo.status).toBe(201);
    expect((await req('POST', '/feriados', { token, corpo: { data: '2027-01-25', descricao: 'Repetido' } })).status).toBe(409);
    expect((await req('GET', '/feriados?ano=2027', { token })).corpo).toHaveLength(11);
    expect((await req('DELETE', `/feriados/${novo.corpo.id}`, { token })).status).toBe(204);
  });
});

describe('equipamentos e importação de AFD', () => {
  it('cadastra o relógio (somente administrador) e valida os campos', async () => {
    expect((await req('POST', '/equipamentos', { token, corpo: { empresaId, nome: 'Relógio', tipo: 'REP_C', ip: '999.1.1.1' } })).status).toBe(400);
    const r = await req('POST', '/equipamentos', {
      token,
      corpo: { empresaId, nome: 'Recepção', tipo: 'REP_C', fabricante: 'Control iD', modelo: 'iDClass 671', numeroSerie: '00004004330000123', ip: '192.168.0.20' },
    });
    expect(r.status).toBe(201);
    equipamentoId = r.corpo.id;
    const { token: colab } = await entrar('colaborador@genck.local');
    expect((await req('GET', '/equipamentos', { token: colab })).status).toBe(403);
  });

  it('importa o AFD, ignora quem não é da empresa e não duplica ao reenviar', async () => {
    const arquivo = gerarAfd671({
      cnpj: '11222333000181',
      razaoSocial: 'EMPRESA DEMONSTRAÇÃO',
      serie: '00004004330000123',
      marcacoes: [
        { nsr: 1, dataHora: dia(2, '08:00'), cpf: '52998224725' },
        { nsr: 2, dataHora: dia(2, '12:00'), cpf: '52998224725' },
        { nsr: 3, dataHora: dia(2, '13:00'), cpf: '11144477735' },
        { nsr: 4, dataHora: dia(2, '17:00'), cpf: '98765432100' }, // não cadastrado
      ],
    });
    const r = await enviar(equipamentoId, arquivo);
    expect(r.status).toBe(201);
    expect(r.corpo).toMatchObject({ layout: '671', importadas: 3, duplicadas: 0, semColaborador: 1, invalidas: 0 });
    expect(JSON.stringify(r.corpo)).not.toContain('98765432100'); // CPF aparece mascarado
    expect(r.corpo.avisos[0].motivo).toContain('***.321-00');

    const de_novo = await enviar(equipamentoId, arquivo);
    expect(de_novo.corpo).toMatchObject({ importadas: 0, duplicadas: 3 });

    const integridade = await req('GET', `/marcacoes/integridade/${empresaId}`, { token });
    expect(integridade.corpo.integra).toBe(true);
  });

  it('recusa arquivo de outro empregador, de outro relógio ou que não é AFD', async () => {
    const outroCnpj = gerarAfd671({ cnpj: '11444777000161', razaoSocial: 'X', serie: '00004004330000123', marcacoes: [] });
    expect((await enviar(equipamentoId, outroCnpj)).status).toBe(400);
    const outroRelogio = gerarAfd671({ cnpj: '11222333000181', razaoSocial: 'X', serie: '55555', marcacoes: [] });
    expect((await enviar(equipamentoId, outroRelogio)).status).toBe(400);
    expect((await enviar(equipamentoId, '<script>alert(1)</script>')).status).toBe(400);
    expect((await enviar(equipamentoId, Buffer.alloc(0))).status).toBe(400);
  });

  it('recusa arquivo grande demais, rota de outro cliente e envio sem login', async () => {
    expect((await enviar(equipamentoId, Buffer.alloc(11 * 1024 * 1024, 0x30))).status).toBe(413);
    expect((await enviar('00000000-0000-4000-8000-000000000000', 'x')).status).toBe(404);
    expect((await enviar(equipamentoId, 'x', 'a.txt', 'token-falso')).status).toBe(401);
  });

  it('lote de importação não pode ser alterado nem apagado no banco', async () => {
    const lista = await req('GET', `/afd/importacoes?equipamentoId=${equipamentoId}`, { token });
    expect(lista.corpo.length).toBeGreaterThanOrEqual(2);
    const prisma = new PrismaClient({ datasourceUrl: URL_BANCO });
    await expect(prisma.importacaoAfd.updateMany({ data: { importadas: 999 } })).rejects.toThrow(/não podem ser alteradas/);
    await expect(prisma.importacaoAfd.deleteMany({})).rejects.toThrow(/não podem ser alteradas/);
    await prisma.$disconnect();
  });
});
