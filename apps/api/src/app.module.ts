import { Global, Module } from '@nestjs/common';
import { AfastamentosController } from './afastamentos/afastamentos.controller';
import { AfastamentosService } from './afastamentos/afastamentos.service';
import { AbonosService } from './justificativas/abonos.service';
import { NotificacoesController, NotificacoesService } from './notificacoes/notificacoes';
import { SolicitacoesController } from './solicitacoes/solicitacoes.controller';
import { FechamentoController } from './fechamento/fechamento.controller';
import { ArquivosFiscaisController } from './afd/arquivos-fiscais.controller';
import { BancoHorasController } from './banco-horas/banco-horas.controller';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AfdController } from './afd/afd.controller';
import { AfdService } from './afd/afd.service';
import { AuditoriaService } from './auditoria/auditoria.service';
import { EquipamentosController } from './equipamentos/equipamentos.controller';
import { FeriadosController } from './feriados/feriados.controller';
import { JustificativasController } from './justificativas/justificativas.controller';
import { RelatoriosController } from './relatorios/relatorios.controller';
import { AuthController } from './auth/auth.controller';
import { RecuperacaoController } from './auth/recuperacao.controller';
import { EmailService } from './seguranca/email.service';
import { CartaoController } from './cartao/cartao.controller';
import { CartaoService } from './cartao/cartao.service';
import { ColaboradoresController } from './colaboradores/colaboradores.controller';
import { AuthGuard } from './common/auth';
import { DashboardController } from './dashboard/dashboard.controller';
import { EmpresasController } from './empresas/empresas.controller';
import { HorariosController } from './horarios/horarios.controller';
import { MarcacoesController } from './marcacoes/marcacoes.controller';
import { MarcacoesService } from './marcacoes/marcacoes.service';
import { PrismaService } from './prisma/prisma.service';
import { config } from './seguranca/config';
import { EventosSegurancaService } from './seguranca/eventos.service';
import { LimiteGuard } from './seguranca/limite.guard';
import { SegurancaController } from './seguranca/seguranca.controller';
import { SessoesService } from './seguranca/sessoes.service';
import { UsuariosController } from './usuarios/usuarios.controller';

@Global()
@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: config().JWT_SECRET,
      signOptions: { algorithm: 'HS256' },
      verifyOptions: { algorithms: ['HS256'] },
    }),
    // Limite geral por IP: 120 requisições por minuto. Rotas sensíveis têm limites próprios.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
  ],
  controllers: [
    AuthController,
    RecuperacaoController,
    SegurancaController,
    DashboardController,
    EmpresasController,
    ColaboradoresController,
    HorariosController,
    MarcacoesController,
    CartaoController,
    UsuariosController,
    FeriadosController,
    EquipamentosController,
    AfdController,
    JustificativasController,
    RelatoriosController,
    BancoHorasController,
    AfastamentosController,
    SolicitacoesController,
    NotificacoesController,
    FechamentoController,
    ArquivosFiscaisController,
  ],
  providers: [
    NotificacoesService,
    AfastamentosService,
    AbonosService,
    PrismaService,
    AuditoriaService,
    EventosSegurancaService,
    SessoesService,
    MarcacoesService,
    CartaoService,
    AfdService,
    EmailService,
    { provide: APP_GUARD, useClass: LimiteGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
