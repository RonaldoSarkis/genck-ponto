import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Perfil } from '@prisma/client';

export interface UsuarioLogado {
  sub: string;
  clienteId: string;
  perfil: Perfil;
  colaboradorId: string | null;
  nome: string;
}

const PUBLICO = 'rota-publica';
const PERFIS = 'perfis';

/** Rota acessível sem autenticação. */
export const Publico = () => SetMetadata(PUBLICO, true);
/** Restringe a rota aos perfis informados. */
export const Perfis = (...perfis: Perfil[]) => SetMetadata(PERFIS, perfis);

export const Usuario = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): UsuarioLogado => ctx.switchToHttp().getRequest().usuario,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const alvos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICO, alvos)) return true;

    const req = ctx.switchToHttp().getRequest();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException('Sessão não informada');
    try {
      req.usuario = await this.jwt.verifyAsync<UsuarioLogado>(token);
    } catch {
      throw new UnauthorizedException('Sessão expirada ou inválida');
    }

    const perfis = this.reflector.getAllAndOverride<Perfil[]>(PERFIS, alvos);
    if (perfis?.length && !perfis.includes(req.usuario.perfil)) {
      throw new ForbiddenException('Seu perfil não tem acesso a esta função');
    }
    return true;
  }
}
