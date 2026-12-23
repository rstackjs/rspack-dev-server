const WebSocket = require('ws');
const { rspack } = require('@rspack/core');
const { RspackDevServer: Server } = require('@rspack/dev-server');
const WebsocketServer = require('../../src/servers/WebsocketServer');
const config = require('../fixtures/client-config/rspack.config');
const runBrowser = require('../helpers/run-browser');
const port = require('../helpers/ports-map')['web-socket-communication'];

rs.setConfig({ testTimeout: 60_000 });

describe('web socket communication', () => {
  const webSocketServers = ['ws'];

  for (const websocketServer of webSocketServers) {
    it(`should work and close web socket client connection when web socket server closed ("${websocketServer}")`, async () => {
      WebsocketServer.heartbeatInterval = 100;

      const compiler = rspack(config);
      const devServerOptions = {
        port,
        webSocketServer: websocketServer,
      };
      const server = new Server(devServerOptions, compiler);

      await server.start();

      const { page, browser } = await runBrowser();

      try {
        const pageErrors = [];
        const consoleMessages = [];

        page
          .on('console', (message) => {
            consoleMessages.push(message.text());
          })
          .on('pageerror', (error) => {
            pageErrors.push(error);
          });

        await page.goto(`http://127.0.0.1:${port}/`, {
          waitUntil: 'networkidle0',
        });

        await server.stop();
        await new Promise((resolve) => {
          const interval = setInterval(() => {
            if (consoleMessages.includes('[rspack-dev-server] Disconnected!')) {
              clearInterval(interval);

              resolve();
            }
          }, 100);
        });

        expect(consoleMessages).toMatchSnapshot('console messages');
        expect(pageErrors).toMatchSnapshot('page errors');
      } finally {
        await browser.close();
      }
    });

    it(`should work and terminate client that is not alive ("${websocketServer}")`, async () => {
      WebsocketServer.heartbeatInterval = 100;

      const compiler = rspack(config);
      const devServerOptions = {
        port,
        webSocketServer: websocketServer,
      };
      const server = new Server(devServerOptions, compiler);

      await server.start();

      const { page, browser } = await runBrowser();

      try {
        const pageErrors = [];
        const consoleMessages = [];

        page
          .on('console', (message) => {
            consoleMessages.push(message);
          })
          .on('pageerror', (error) => {
            pageErrors.push(error);
          });

        await page.goto(`http://127.0.0.1:${port}/`, {
          waitUntil: 'networkidle0',
        });
        await browser.close();

        // Wait heartbeat
        await new Promise((resolve) => {
          setTimeout(() => {
            resolve();
          }, 200);
        });

        expect(server.webSocketServer.clients.length).toBe(0);
        expect(
          consoleMessages.map((message) => message.text()),
        ).toMatchSnapshot('console messages');
        expect(pageErrors).toMatchSnapshot('page errors');
      } finally {
        await server.stop();
      }
    });

    it(`should work and reconnect when the connection is lost ("${websocketServer}")`, async () => {
      WebsocketServer.heartbeatInterval = 100;

      const compiler = rspack(config);
      const devServerOptions = {
        port,
        webSocketServer: websocketServer,
      };
      const server = new Server(devServerOptions, compiler);

      await server.start();

      const { page, browser } = await runBrowser();

      try {
        const pageErrors = [];
        const consoleMessages = [];

        page
          .on('console', (message) => {
            consoleMessages.push(message);
          })
          .on('pageerror', (error) => {
            pageErrors.push(error);
          });

        await page.goto(`http://127.0.0.1:${port}/`, {
          waitUntil: 'networkidle0',
        });

        await server.stop();
        await server.start();

        await page.waitForNavigation({
          waitUntil: 'networkidle0',
        });

        expect(
          consoleMessages.map((message) => message.text()),
        ).toMatchSnapshot('console messages');
        expect(pageErrors).toMatchSnapshot('page errors');
      } finally {
        await browser.close();
        await server.stop();
      }
    });
  }

  it('should send the last completed hash to clients connecting during a rebuild', async () => {
    const compiler = rspack(config);
    const server = new Server({ port }, compiler);
    await server.start();

    try {
      const stats = await new Promise((resolve) =>
        server.middleware.waitUntilValid(resolve),
      );
      const firstHash = stats.hash;
      let receivedHash;

      compiler.hooks.emit.tapPromise('ConnectDuringRebuild', async () => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
          origin: `http://127.0.0.1:${port}`,
        });
        receivedHash = await new Promise((resolve, reject) => {
          ws.on('error', reject);
          ws.on('message', (data) => {
            const message = JSON.parse(data);
            if (message.type === 'hash') resolve(message.data);
          });
        });
        ws.close();
      });

      server.invalidate();
      await new Promise((resolve) => server.middleware.waitUntilValid(resolve));
      expect(receivedHash).toBe(firstHash);
    } finally {
      await server.stop();
    }
  });

  it(`should work and do heartbeat using ("ws" web socket server)`, async () => {
    WebsocketServer.heartbeatInterval = 100;

    const compiler = rspack(config);
    const devServerOptions = {
      port,
      webSocketServer: 'ws',
    };
    const server = new Server(devServerOptions, compiler);

    await server.start();

    server.webSocketServer.heartbeatInterval = 100;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${devServerOptions.port}/ws`, {
        headers: {
          host: `127.0.0.1:${devServerOptions.port}`,
          origin: `http://127.0.0.1:${devServerOptions.port}`,
        },
      });

      let opened = false;
      let received = false;

      ws.on('open', () => {
        opened = true;
      });

      ws.on('error', (error) => {
        reject(error);
      });

      ws.on('ping', () => {
        if (opened && received) {
          ws.close();
        }
      });

      ws.on('message', (data) => {
        const message = JSON.parse(data);

        if (message.type === 'ok') {
          received = true;
        }
      });

      ws.on('close', () => {
        resolve();
      });
    });

    await server.stop();
  });
});
