import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';
import { contextoDe } from '../common/auth';
import { EventosSegurancaService } from './eventos.service';

/** Limite de requisições por IP que também registra o excesso como evento de segurança. */
@Injectable()
export class LimiteGuard extends ThrottlerGuard {
  @Inject(EventosSegurancaService) private readonly eventos!: EventosSegurancaService;

  protected async throwThrottlingException(ctx: ExecutionContext, detalhe: ThrottlerLimitDetail): Promise<void> {
    const req = ctx.switchToHttp().getRequest();
    await this.eventos.registrar('LIMITE_EXCEDIDO', contextoDe(req), { detalhes: { rota: `${req.method} ${req.path}`, limite: detalhe.limit } });
    return super.throwThrottlingException(ctx, detalhe);
  }
}
