import { Controller, ForbiddenException, Get, Param, Query, ParseUUIDPipe } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { CartaoService } from './cartao.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const PeriodoSchema = z.object({ inicio: data, fim: data }).refine((p) => p.inicio <= p.fim, 'Período inválido');

@Controller('cartao-ponto')
export class CartaoController {
  constructor(private readonly cartao: CartaoService) {}

  @Get('meu')
  meu(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(PeriodoSchema)) p: z.infer<typeof PeriodoSchema>) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    return this.cartao.gerar(u.clienteId, u.colaboradorId, p.inicio, p.fim);
  }

  @Get(':colaboradorId')
  @Perfis('ADMIN', 'GESTOR')
  doColaborador(
    @Usuario() u: UsuarioLogado,
    @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string,
    @Query(new ZodPipe(PeriodoSchema)) p: z.infer<typeof PeriodoSchema>,
  ) {
    return this.cartao.gerar(u.clienteId, colaboradorId, p.inicio, p.fim);
  }
}
