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
import type { Request } from 'express';
import { EventosSegurancaService } from '../seguranca/eventos.service';
import { JWT_EMISSOR, JWT_PUBLICO, SessoesService, TokenAcesso } from '../seguranca/sessoes.service';

export type UsuarioLogado = TokenAcesso;

const PUBLICO = 'rota-publica';
const PERFIS = 'perfis';
const SEM_MFA = 'permitir-sem-mfa';
const COM_SENHA_PROVISORIA = 'permitir-senha-provisoria';

/** Rota acessível sem autenticação. */
export const Publico = () => SetMetadata(PUBLICO, true);
/** Restringe a rota aos perfis informados (menor privilégio). */
export const Perfis = (...perfis: Perfil[]) => SetMetadata(PERFIS, perfis);
/** Rota liberada antes de concluir o MFA (só para configurar o próprio MFA e sair). */
export const PermitirSemMfa = () => SetMetadata(SEM_MFA, true);
/** Rota liberada enquanto o usuário ainda usa senha provisória (só ver o próprio perfil, trocar a senha e sair). */
export const PermitirSenhaProvisoria = () => SetMetadata(COM_SENHA_PROVISORIA, true);

export const Usuario = createParamDecorator((_: unknown, ctx: ExecutionContext): UsuarioLogado => ctx.switchToHttp().getRequest().usuario);

export const contextoDe = (req: Request) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly sessoes: SessoesService,
    private readonly eventos: EventosSegurancaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const alvos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICO, alvos)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioLogado }>();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException('Sessão não informada');

    let usuario: UsuarioLogado;
    try {
      usuario = await this.jwt.verifyAsync<UsuarioLogado>(token, { algorithms: ['HS256'], issuer: JWT_EMISSOR, audience: JWT_PUBLICO });
    } catch {
      throw new UnauthorizedException('Sessão expirada ou inválida');
    }
    // Sessão revogada (logout, troca de senha, suspeita de roubo) deixa de valer na hora.
    if (!usuario.sid || !(await this.sessoes.sessaoValida(usuario.sid, usuario.sub))) {
      throw new UnauthorizedException('Sessão encerrada');
    }
    req.usuario = usuario;

    if (usuario.trocarSenha && !this.reflector.getAllAndOverride<boolean>(COM_SENHA_PROVISORIA, alvos)) {
      throw new ForbiddenException({ codigo: 'TROCA_SENHA_OBRIGATORIA', mensagem: 'Defina uma senha nova para continuar' });
    }

    if (!usuario.mfa && !this.reflector.getAllAndOverride<boolean>(SEM_MFA, alvos)) {
      throw new ForbiddenException({ codigo: 'MFA_OBRIGATORIO', mensagem: 'Configure a verificação em duas etapas para continuar' });
    }

    const perfis = this.reflector.getAllAndOverride<Perfil[]>(PERFIS, alvos);
    if (perfis?.length && !perfis.includes(usuario.perfil)) {
      await this.eventos.registrar('ACESSO_NEGADO', contextoDe(req), {
        usuarioId: usuario.sub,
        clienteId: usuario.clienteId,
        detalhes: { rota: `${req.method} ${req.route?.path ?? req.path}`, perfil: usuario.perfil },
      });
      throw new ForbiddenException('Seu perfil não tem acesso a esta função');
    }
    return true;
  }
}
