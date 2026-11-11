// globalSetup ของชุด API และเบราว์เซอร์: หยุดทั้งชุดถ้าเซิร์ฟเวอร์ทดสอบหรือ sink ยังไม่เปิด
import net from 'node:net';
import { SINK_HOST, SINK_PORT, TEST_BASE_URL, prepareTestProcessEnv } from './safety.mjs';

function isOpen(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = net.connect(port, host);
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
    socket.once('timeout', () => {
      socket.destroy();
      done(false);
    });
  });
}

export default async function requireServer() {
  prepareTestProcessEnv();
  const { hostname, port } = new URL(TEST_BASE_URL);
  if (!(await isOpen(hostname, Number(port)))) {
    throw new Error('Test server is not running. Start it with: npm run test:server:start');
  }
  if (!(await isOpen(SINK_HOST, SINK_PORT))) {
    throw new Error('SMTP sink is not running. Refusing to test: mail could leave this machine.');
  }
}
