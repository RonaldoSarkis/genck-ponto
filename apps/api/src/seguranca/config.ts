import { z } from 'zod';

/**
 * Configuração validada na inicialização. Em produção o servidor se recusa a subir
 * com segredos fracos, padrão de exemplo ou conexão sem TLS com o banco.
 */
const EXEMPLOS = ['troque-esta-chave-em-producao', 'ci-somente-teste'];

const Esquema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa de ao menos 32 caracteres'),
    // Chave de 32 bytes em base64 para AES-256-GCM (gere com: openssl rand -base64 32)
    DATA_ENCRYPTION_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'DATA_ENCRYPTION_KEY deve ter 32 bytes em base64'),
    CORS_ORIGIN: z.string().min(1),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    MFA_OBRIGATORIO_GESTORES: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    LIMITE_LOGIN_POR_MINUTO: z.coerce.number().int().positive().default(5),
    // E-mail ("esqueci minha senha"). Sem SMTP_HOST, a recuperação por e-mail fica desligada.
    APP_URL: z.url().optional(),
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().min(3).default('Genck Ponto <nao-responda@genck.com.br>'),
    // starttls (porta 587), tls (porta 465) ou nenhum (só para servidor de testes local)
    SMTP_TLS: z.enum(['starttls', 'tls', 'nenhum']).default('starttls'),
    // Identificação legal do sistema nos arquivos da Portaria 671 (AFD do REP-P e AEJ)
    REP_P_INPI: z.string().regex(/^\d{1,17}$/, 'REP_P_INPI: só dígitos (registro do programa no INPI)').optional(),
    DESENVOLVEDOR_DOC: z.string().regex(/^(\d{11}|\d{14})$/, 'DESENVOLVEDOR_DOC: CNPJ ou CPF, só dígitos').optional(),
    DESENVOLVEDOR_NOME: z.string().min(2).max(150).default('Genck Soluções'),
    DESENVOLVEDOR_EMAIL: z.string().email().max(50).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.SMTP_HOST && !c.APP_URL) ctx.addIssue({ code: 'custom', message: 'Com e-mail ligado, informe APP_URL (endereço do painel, usado no link)', path: ['APP_URL'] });
    if (c.NODE_ENV !== 'production') return;
    if (c.SMTP_HOST && c.SMTP_TLS === 'nenhum') ctx.addIssue({ code: 'custom', message: 'Em produção o e-mail precisa de TLS', path: ['SMTP_TLS'] });
    if (c.APP_URL && !c.APP_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', message: 'Em produção APP_URL precisa ser https://', path: ['APP_URL'] });
    if (EXEMPLOS.includes(c.JWT_SECRET)) ctx.addIssue({ code: 'custom', message: 'JWT_SECRET de exemplo em produção', path: ['JWT_SECRET'] });
    if (!/sslmode=(require|verify-ca|verify-full)/.test(c.DATABASE_URL))
      ctx.addIssue({ code: 'custom', message: 'Em produção a conexão com o banco deve usar TLS (sslmode=require ou verify-full)', path: ['DATABASE_URL'] });
    if (c.CORS_ORIGIN.split(',').some((o) => !o.startsWith('https://')))
      ctx.addIssue({ code: 'custom', message: 'Em produção CORS_ORIGIN só aceita origens https://', path: ['CORS_ORIGIN'] });
    if (!c.MFA_OBRIGATORIO_GESTORES) ctx.addIssue({ code: 'custom', message: 'MFA não pode ser desligado em produção', path: ['MFA_OBRIGATORIO_GESTORES'] });
  });

export type Config = z.infer<typeof Esquema>;

let cache: Config | null = null;

export function config(): Config {
  if (cache) return cache;
  const r = Esquema.safeParse(process.env);
  if (!r.success) {
    const erros = r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuração insegura ou incompleta:\n${erros}`);
  }
  cache = r.data;
  return cache;
}

export const producao = () => config().NODE_ENV === 'production';
