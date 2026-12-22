const net = require('node:net');
const { rspack } = require('@rspack/core');
const { RspackDevServer: Server } = require('@rspack/dev-server');
const config = require('../fixtures/client-config/rspack.config');
const runBrowser = require('../helpers/run-browser');
const portsMap = require('../helpers/ports-map');

const { port } = portsMap;

describe('port', () => {
  const ports = [
    '<not-specified>',
    // eslint-disable-next-line no-undefined
    undefined,
    'auto',
    port,
    `${port}`,
    0,
    '-1',
    '99999',
  ];

  for (const testedPort of ports) {
    it(`should work using "${testedPort}" port `, async () => {
      const compiler = rspack(config);
      const devServerOptions = {};

      let usedPort;

      if (
        testedPort === '<not-specified>' ||
        typeof testedPort === 'undefined'
      ) {
        process.env.RSPACK_DEV_SERVER_BASE_PORT = port;
        usedPort = port;
      } else if (testedPort === 'auto') {
        process.env.RSPACK_DEV_SERVER_BASE_PORT = port;
        devServerOptions.port = testedPort;
        usedPort = port;
      } else {
        devServerOptions.port = testedPort;
        usedPort = testedPort;
      }

      const server = new Server(devServerOptions, compiler);

      let errored;

      try {
        await server.start();
      } catch (error) {
        errored = error;
      }

      if (testedPort === '-1' || testedPort === '99999') {
        const errorMessageRegExp = /options.port should be >= 0 and < 65536/;

        try {
          expect(errored.message).toMatch(errorMessageRegExp);
        } finally {
          await server.stop();
        }

        return;
      }

      const address = server.server.address();

      if (testedPort === 0) {
        expect(typeof address.port).toBe('number');
      } else {
        expect(address.port).toBe(Number(usedPort));
      }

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

        await page.goto(`http://127.0.0.1:${address.port}/`, {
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

      if (
        testedPort === '<not-specified>' ||
        typeof testedPort === 'undefined'
      ) {
        process.env.RSPACK_DEV_SERVER_BASE_PORT = undefined;
      }
    });
  }
});

describe('RSPACK_DEV_SERVER_EXCLUDED_PORTS', () => {
  const [busyPort, excludedPort, freePort] = portsMap['excluded-ports'];

  afterEach(() => {
    delete process.env.RSPACK_DEV_SERVER_BASE_PORT;
    delete process.env.RSPACK_DEV_SERVER_EXCLUDED_PORTS;
  });

  it('should skip excluded ports when using "auto" port', async () => {
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(busyPort, resolve));

    process.env.RSPACK_DEV_SERVER_BASE_PORT = busyPort;
    process.env.RSPACK_DEV_SERVER_EXCLUDED_PORTS = `1, ${excludedPort}`;

    const server = new Server({ port: 'auto' }, rspack(config));

    try {
      await server.start();

      expect(server.server.address().port).toBe(freePort);
    } finally {
      await server.stop();
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  it('should not apply excluded ports to a specified port', async () => {
    process.env.RSPACK_DEV_SERVER_EXCLUDED_PORTS = `${excludedPort}`;

    const server = new Server({ port: excludedPort }, rspack(config));

    try {
      await server.start();

      expect(server.server.address().port).toBe(excludedPort);
    } finally {
      await server.stop();
    }
  });
});
