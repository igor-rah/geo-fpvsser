import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { factionsRouter } from './routes/factions.js';
import { missionsRouter } from './routes/missions.js';
import { osmRouter } from './routes/osm.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const app = express();
const PORT = Number.parseInt(process.env.PORT || '3001', 10);

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    llmEnabled: Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY),
  });
});

app.use('/api/factions', factionsRouter);
app.use('/api/missions', missionsRouter);
app.use('/api/osm', osmRouter);

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server error]', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`[GEO-FPVSSER SERVER] Listening on http://localhost:${PORT}`);
});
