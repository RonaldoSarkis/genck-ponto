import { Body, Controller, ForbiddenException, Get, Param, Post, ParseUUIDPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { MarcacoesService } from './marcacoes.service';

const RegistrarSchema = z.object({
  origem: z.enum(['APP', 'WEB']).default('WEB'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

const AjusteSchema = z.object({
  colaboradorId: z.string().uuid(),
  tipo: z.enum(['INCLUSAO', 'DESCONSIDERACAO']),
  marcacaoId: z.string().uuid().optional(),
  dataHora: z.coerce.date().optional(),
  motivo: z.string().min(3, 'Informe o motivo do ajuste'),
});

@Controller('marcacoes')
export class MarcacoesController {
  constructor(private readonly marcacoes: MarcacoesService) {}

  /** "Meu ponto": o próprio colaborador registra a marcação (REP-P). */
  @Post('registrar')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  registrar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(RegistrarSchema)) dados: z.infer<typeof RegistrarSchema>) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    return this.marcacoes.registrar({ ...dados, colaboradorId: u.colaboradorId, clienteId: u.clienteId });
  }

  @Post('ajustes')
  @Perfis('ADMIN', 'GESTOR')
  ajustar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(AjusteSchema)) dados: z.infer<typeof AjusteSchema>) {
    return this.marcacoes.ajustar(u, dados);
  }

  @Get('integridade/:empresaId')
  @Perfis('ADMIN', 'GESTOR')
  integridade(@Usuario() u: UsuarioLogado, @Param('empresaId', new ParseUUIDPipe()) empresaId: string) {
    return this.marcacoes.verificarIntegridade(u.clienteId, empresaId);
  }
}
