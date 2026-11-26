import { Body, Controller, Get, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { Publico, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const LoginSchema = z.object({
  email: z.string().email('Digite um e-mail válido').transform((e) => e.toLowerCase().trim()),
  senha: z.string().min(1, 'Campo obrigatório'),
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Publico()
  @Post('login')
  async login(@Body(new ZodPipe(LoginSchema)) dados: z.infer<typeof LoginSchema>) {
    const usuario = await this.prisma.usuario.findUnique({ where: { email: dados.email } });
    const valido = usuario?.ativo && (await argon2.verify(usuario.senhaHash, dados.senha));
    if (!usuario || !valido) throw new UnauthorizedException('E-mail ou senha incorretos');

    const payload: UsuarioLogado = {
      sub: usuario.id,
      clienteId: usuario.clienteId,
      perfil: usuario.perfil,
      colaboradorId: usuario.colaboradorId,
      nome: usuario.nome,
    };
    return {
      token: await this.jwt.signAsync(payload),
      usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil, colaboradorId: usuario.colaboradorId },
    };
  }

  @Get('me')
  me(@Usuario() usuario: UsuarioLogado) {
    return usuario;
  }
}
