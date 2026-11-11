// SMTP ปลอมในเครื่อง: รับอีเมลแล้วเขียนลงไฟล์ ไม่ส่งต่อออกนอกเครื่องเด็ดขาด
// ฟังเฉพาะ 127.0.0.1 ไฟล์ปลายทางอยู่ใน tests/.tmp ซึ่งไม่ขึ้น git เพราะอาจมีอีเมลจริงจากฐาน Local
import net from 'node:net';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const port = Number(process.env.SINK_PORT || 2525);
const file = resolve(process.env.SINK_FILE || 'tests/.tmp/smtp-sink.jsonl');
mkdirSync(dirname(file), { recursive: true });

const addressOf = (line) => (line.match(/<([^>]*)>/) || [])[1] || '';

function handleConnection(socket) {
  let inData = false;
  let authStep = 0;
  let buffer = '';
  let dataLines = [];
  let mailFrom = '';
  let rcptTo = [];

  socket.setEncoding('utf8');
  socket.on('error', () => {});
  socket.write('220 tsrm-test-sink ESMTP\r\n');

  const handleLine = (line) => {
    if (inData) {
      if (line === '.') {
        inData = false;
        const raw = dataLines.join('\r\n');
        appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), from: mailFrom, to: rcptTo, raw })}\n`);
        dataLines = [];
        mailFrom = '';
        rcptTo = [];
        socket.write('250 2.0.0 stored by test sink\r\n');
      } else {
        dataLines.push(line.startsWith('..') ? line.slice(1) : line);
      }
      return;
    }

    if (authStep === 1) {
      authStep = 2;
      socket.write('334 UGFzc3dvcmQ6\r\n');
      return;
    }
    if (authStep === 2) {
      authStep = 0;
      socket.write('235 2.7.0 accepted\r\n');
      return;
    }

    const upper = line.toUpperCase();
    if (upper.startsWith('EHLO')) {
      socket.write('250-tsrm-test-sink\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 SIZE 52428800\r\n');
    } else if (upper.startsWith('HELO')) {
      socket.write('250 tsrm-test-sink\r\n');
    } else if (upper.startsWith('AUTH LOGIN')) {
      authStep = 1;
      socket.write('334 VXNlcm5hbWU6\r\n');
    } else if (upper.startsWith('AUTH')) {
      socket.write('235 2.7.0 accepted\r\n');
    } else if (upper.startsWith('MAIL FROM')) {
      mailFrom = addressOf(line);
      socket.write('250 2.1.0 ok\r\n');
    } else if (upper.startsWith('RCPT TO')) {
      rcptTo.push(addressOf(line));
      socket.write('250 2.1.5 ok\r\n');
    } else if (upper === 'DATA') {
      inData = true;
      socket.write('354 end with <CRLF>.<CRLF>\r\n');
    } else if (upper === 'RSET') {
      mailFrom = '';
      rcptTo = [];
      socket.write('250 2.0.0 ok\r\n');
    } else if (upper === 'NOOP') {
      socket.write('250 2.0.0 ok\r\n');
    } else if (upper === 'QUIT') {
      socket.end('221 2.0.0 bye\r\n');
    } else {
      socket.write('502 5.5.2 not implemented\r\n');
    }
  };

  socket.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\r\n')) !== -1) {
      handleLine(buffer.slice(0, index));
      buffer = buffer.slice(index + 2);
    }
  });
}

net.createServer(handleConnection).listen(port, '127.0.0.1', () => {
  console.log(`SMTP sink listening on 127.0.0.1:${port}, writing to ${file}`);
});
