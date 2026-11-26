/**
 * Dados de demonstração para desenvolvimento local.
 * Usuários criados (senha definida em SEED_SENHA; se ausente, uma senha aleatória é gerada e exibida uma única vez):
 *   admin@genck.local        perfil ADMIN
 *   colaborador@genck.local  perfil COLABORADOR (vinculado a "Ana Souza")
 * Nunca rode este seed em produção.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();
const SENHA = process.env.SEED_SENHA ?? randomBytes(12).toString('base64url');
const ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Seed de demonstração bloqueado em produção');

  const existente = await prisma.usuario.findUnique({ where: { email: 'admin@genck.local' } });
  if (existente) {
    console.log('Seed já aplicado.');
    return;
  }

  const cliente = await prisma.cliente.create({ data: { nome: 'Genck Soluções (demonstração)' } });
  const empresa = await prisma.empresa.create({
    data: {
      clienteId: cliente.id,
      razaoSocial: 'Comércio Exemplo Ltda',
      nomeFantasia: 'Loja Exemplo',
      cnpj: '11222333000181',
      endereco: 'Sorocaba - SP',
      departamentos: { create: [{ nome: 'Vendas' }, { nome: 'Administrativo' }] },
    },
    include: { departamentos: true },
  });

  const dias = [0, 1, 2, 3, 4, 5, 6].map((d) =>
    d === 0
      ? { diaSemana: d, folga: true }
      : d === 6
        ? { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00' }
        : { diaSemana: d, folga: false, entrada1: '08:00', saida1: '12:00', entrada2: '13:00', saida2: '17:00' },
  );
  const horario = await prisma.horario.create({
    data: { clienteId: cliente.id, nome: 'Comercial 44h', toleranciaMinutos: 10, dias: { create: dias } },
  });
  const funcao = await prisma.funcao.create({ data: { clienteId: cliente.id, nome: 'Vendedor(a)' } });

  const pessoas = [
    { nome: 'Ana Souza', cpf: '52998224725', matricula: '001' },
    { nome: 'Bruno Lima', cpf: '11144477735', matricula: '002' },
    { nome: 'Carla Mendes', cpf: '39053344705', matricula: '003' },
  ];
  const colaboradores = [];
  for (const p of pessoas) {
    colaboradores.push(
      await prisma.colaborador.create({
        data: {
          ...p,
          empresaId: empresa.id,
          departamentoId: empresa.departamentos[0].id,
          funcaoId: funcao.id,
          horarioId: horario.id,
          admissao: new Date('2025-01-02'),
        },
      }),
    );
  }

  const senhaHash = await argon2.hash(SENHA, ARGON2);
  await prisma.usuario.create({
    data: { clienteId: cliente.id, nome: 'Administrador Genck', email: 'admin@genck.local', senhaHash, perfil: 'ADMIN' },
  });
  await prisma.usuario.create({
    data: {
      clienteId: cliente.id,
      nome: 'Ana Souza',
      email: 'colaborador@genck.local',
      senhaHash,
      perfil: 'COLABORADOR',
      colaboradorId: colaboradores[0].id,
    },
  });
  await prisma.feriado.create({ data: { clienteId: cliente.id, data: new Date('2026-12-25'), descricao: 'Natal' } });

  console.log('Seed aplicado: admin@genck.local e colaborador@genck.local');
  if (!process.env.SEED_SENHA) console.log(`Senha gerada para os dois usuários (anote, não será exibida de novo): ${SENHA}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
