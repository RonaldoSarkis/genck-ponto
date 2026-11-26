/** Cria um segundo cliente para os testes de isolamento entre clientes. */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();
(async () => {
  const cliente = await prisma.cliente.create({ data: { nome: 'Outro cliente' } });
  const empresa = await prisma.empresa.create({ data: { clienteId: cliente.id, razaoSocial: 'Outra Empresa SA', cnpj: '11444777000161' } });
  await prisma.colaborador.create({ data: { empresaId: empresa.id, nome: 'Pessoa de Outro Cliente', cpf: '15350946056', admissao: new Date('2025-01-01') } });
  await prisma.usuario.create({
    data: { clienteId: cliente.id, nome: 'Admin B', email: 'admin@outro.local', perfil: 'ADMIN', senhaHash: await argon2.hash(process.env.SEED_SENHA!) },
  });
  await prisma.$disconnect();
})();
