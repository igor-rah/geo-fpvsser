import { Router } from 'express';
import { FACTIONS, TARGETS } from '../services/missionStore.js';

export const factionsRouter = Router();

factionsRouter.get('/', (_req, res) => {
  const enriched = FACTIONS.map((faction) => {
    const missionCount = TARGETS.filter((t) =>
      faction.opponents.includes(t.ownerFaction)
    ).length;
    const opponentNames = faction.opponents
      .map((id) => FACTIONS.find((f) => f.id === id)?.shortName)
      .filter(Boolean);
    return {
      ...faction,
      missionCount,
      opponentNames,
    };
  });
  res.json({ factions: enriched });
});
