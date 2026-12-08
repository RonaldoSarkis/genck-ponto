import { BadRequestException, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AfdService } from './afd.service';

/** Tamanho máximo do arquivo (cerca de 200 mil marcações no layout 671). */
export const AFD_LIMITE = '10mb';

const NomeSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform((s) => s.replace(/[^\p{L}\p{N} ._()-]/gu, '_')),
});
const FiltroSchema = z.object({ equipamentoId: z.string().uuid().optional() });

@Controller('afd')
@Perfis('ADMIN', 'GESTOR')
export class AfdController {
  constructor(private readonly afd: AfdService) {}

  /** Corpo: o arquivo AFD em bytes (application/octet-stream). O arquivo não é guardado, só o hash SHA-256. */
  @Post('importar/:equipamentoId')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  importar(
    @Usuario() u: UsuarioLogado,
    @Param('equipamentoId', new ParseUUIDPipe()) equipamentoId: string,
    @Query(new ZodPipe(NomeSchema)) { nome }: z.infer<typeof NomeSchema>,
    @Req() req: Request,
  ) {
    if (!Buffer.isBuffer(req.body)) throw new BadRequestException('Envie o arquivo como application/octet-stream');
    return this.afd.importar(u, equipamentoId, nome, req.body);
  }

  @Get('importacoes')
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(FiltroSchema)) f: z.infer<typeof FiltroSchema>) {
    return this.afd.listar(u, f.equipamentoId);
  }
}
