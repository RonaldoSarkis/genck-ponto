import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuditoriaService } from './auditoria/auditoria.service';
import { AuthController } from './auth/auth.controller';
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

const segredo = process.env.JWT_SECRET;
if (!segredo) throw new Error('Defina JWT_SECRET no arquivo .env');

@Global()
@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: segredo,
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN ?? '8h') as `${number}h` },
    }),
  ],
  controllers: [
    AuthController,
    DashboardController,
    EmpresasController,
    ColaboradoresController,
    HorariosController,
    MarcacoesController,
    CartaoController,
  ],
  providers: [PrismaService, AuditoriaService, MarcacoesService, CartaoService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
