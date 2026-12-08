import { createServer, Server } from 'node:net';

/** Servidor SMTP mínimo para testes: aceita tudo e guarda as mensagens recebidas. */
export function smtpFalso(porta: number) {
  const mensagens: Array<{ para: string; dados: string }> = [];
  const servidor: Server = createServer((s) => {
    let dados = '';
    let lendoDados = false;
    let para = '';
    s.write('220 teste ESMTP\r\n');
    s.on('data', (b) => {
      for (const linha of b.toString('latin1').split('\r\n')) {
        if (lendoDados) {
          if (linha === '.') {
            lendoDados = false;
            mensagens.push({ para, dados });
            dados = '';
            s.write('250 OK\r\n');
          } else dados += linha + '\n';
          continue;
        }
        if (!linha) continue;
        const cmd = linha.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') s.write('250 teste\r\n');
        else if (cmd === 'RCPT') {
          para = /<([^>]+)>/.exec(linha)?.[1] ?? '';
          s.write('250 OK\r\n');
        } else if (cmd === 'DATA') {
          lendoDados = true;
          s.write('354 envie\r\n');
        } else if (cmd === 'QUIT') {
          s.write('221 tchau\r\n');
          s.end();
        } else s.write('250 OK\r\n');
      }
    });
  });
  servidor.listen(porta, '127.0.0.1');
  return { mensagens, fechar: () => new Promise<void>((r) => servidor.close(() => r())) };
}
