import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { NightShiftEngine } from './src/server/nightShiftEngine.js';
import { buildCrewTemplate, buildReadmeTemplate } from './src/server/templates.js';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const engine = new NightShiftEngine();

  app.get('/api/status', (_req, res) => {
    res.json(engine.getState());
  });

  app.post('/api/shift/start', (req, res) => {
    const mode = req.body?.mode === 'scheduled' ? 'scheduled' : req.body?.mode === 'accelerated' ? 'accelerated' : undefined;
    const pauseForDrill = typeof req.body?.pauseForDrill === 'boolean' ? req.body.pauseForDrill : undefined;
    res.json(engine.start(mode, pauseForDrill));
  });

  app.post('/api/shift/step', (_req, res) => {
    res.json(engine.stepOnce());
  });

  app.post('/api/shift/pause', (_req, res) => {
    res.json(engine.pause());
  });

  app.post('/api/shift/crash', (_req, res) => {
    res.json(engine.triggerCrash());
  });

  app.post('/api/shift/resume', (_req, res) => {
    res.json(engine.resumeFromCheckpoint());
  });

  app.post('/api/shift/reset', (_req, res) => {
    res.json(engine.reset());
  });

  app.post('/api/config', (req, res) => {
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(engine.updateConfig(patch));
  });

  app.post('/api/sonar/scan', async (_req, res) => {
    try {
      const result = await engine.scanSonarCloud();
      res.json(result);
    } catch {
      res.status(502).json({
        mode: 'live',
        importedCount: 0,
        message: 'Unable to reach SonarQube Cloud right now. Check network access and project key.',
        state: engine.getState(),
      });
    }
  });

  app.post('/api/issues/:id/decision', (req, res) => {
    const issueId = String(req.params.id || '');
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'skip' && decision !== 'requeue') {
      res.status(400).json({ error: 'Invalid decision. Expected approve, skip, or requeue.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 240) : undefined;
    try {
      res.json(engine.applyIssueDecision(issueId, decision, reason));
    } catch {
      res.status(404).json({ error: 'Issue candidate not found.' });
    }
  });

  app.get('/api/logs', (req, res) => {
    const level = typeof req.query.level === 'string' ? req.query.level : 'ALL';
    const agent = typeof req.query.agent === 'string' ? req.query.agent : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    res.json({ entries: engine.getLogs(level, agent, search) });
  });

  app.get('/api/report', (_req, res) => {
    res.json(engine.getMorningReport());
  });

  app.get('/api/templates', (_req, res) => {
    const { config } = engine.getState();
    res.json({
      readme: buildReadmeTemplate(config),
      crew: buildCrewTemplate(config),
      envExample: [
        'SONARQUBE_TOKEN=',
        `SONARQUBE_PROJECT_KEY=${config.sonarProjectKey}`,
        'GITHUB_TOKEN=',
        `GITHUB_REPO=${config.repoSlug}`,
        `POLL_INTERVAL_MINUTES=${config.pollIntervalMinutes}`,
        `PAUSE_FOR_DRILL=${config.pauseForDrill ? '1' : '0'}`,
      ].join('\n'),
    });
  });

  app.get('/api/download/:artifact', (req, res) => {
    const artifact = String(req.params.artifact || '');
    const { config } = engine.getState();

    if (artifact === 'night-shift.log') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="night-shift.log"');
      res.send(engine.getRawLogFile());
      return;
    }
    if (artifact === 'morning-report.md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="morning-report.md"');
      res.send(engine.getMorningReport().markdown);
      return;
    }
    if (artifact === 'checkpoints.json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="checkpoints.json"');
      res.send(engine.getRawCheckpointsFile());
      return;
    }
    if (artifact === 'README.md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="README.md"');
      res.send(buildReadmeTemplate(config));
      return;
    }
    if (artifact === 'crew-template.ts') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="crew.ts"');
      res.send(buildCrewTemplate(config));
      return;
    }
    if (artifact === 'env.example') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename=".env.example"');
      res.send(
        [
          'SONARQUBE_TOKEN=',
          `SONARQUBE_PROJECT_KEY=${config.sonarProjectKey}`,
          'GITHUB_TOKEN=',
          `GITHUB_REPO=${config.repoSlug}`,
          `POLL_INTERVAL_MINUTES=${config.pollIntervalMinutes}`,
          `PAUSE_FOR_DRILL=${config.pauseForDrill ? '1' : '0'}`,
        ].join('\n')
      );
      return;
    }
    res.status(404).json({ error: 'Artifact not found.' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output missing. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    process.stdout.write(`NightShift Crew server listening on http://localhost:${PORT}\n`);
  });
}

bootstrap().catch((err) => {
  process.stderr.write(`Server startup error: ${String(err)}\n`);
  process.exit(1);
});
