import { Controller, Get } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

@Controller('dashboard')
@Perfis('ADMIN', 'GESTOR')
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async resumo(@Usuario() u: UsuarioLogado) {
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const inicioHoje = new Date(`${hoje}T00:00:00-03:00`);
    const doCliente = { empresa: { clienteId: u.clienteId } };

    const [empresas, colaboradoresAtivos, marcacoesHoje, presentes, ultimas, afastados] = await Promise.all([
      this.prisma.empresa.count({ where: { clienteId: u.clienteId, ativo: true } }),
      this.prisma.colaborador.count({ where: { ...doCliente, ativo: true } }),
      this.prisma.marcacao.count({ where: { ...doCliente, dataHora: { gte: inicioHoje } } }),
      this.prisma.marcacao.groupBy({ by: ['colaboradorId'], where: { ...doCliente, dataHora: { gte: inicioHoje } } }),
      this.prisma.marcacao.findMany({
        where: doCliente,
        orderBy: { dataHora: 'desc' },
        take: 8,
        include: { colaborador: { select: { nome: true } } },
      }),
      this.prisma.afastamento.count({
        where: { colaborador: { ...doCliente, ativo: true }, canceladoEm: null, inicio: { lte: new Date(`${hoje}T00:00:00Z`) }, fim: { gte: new Date(`${hoje}T00:00:00Z`) } },
      }),
    ]);

    return {
      empresas,
      colaboradoresAtivos,
      marcacoesHoje,
      presentesHoje: presentes.length,
      afastadosHoje: afastados,
      ultimasMarcacoes: ultimas.map((m) => ({ id: m.id, colaborador: m.colaborador.nome, dataHora: m.dataHora, origem: m.origem, nsr: m.nsr })),
    };
  }
}
