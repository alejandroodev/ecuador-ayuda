import type { Context } from 'hono';
import type { AppConfig } from './config.js';
import type { Db } from './db/types.js';
import type { Role } from '../shared/constants.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export type AppEnv = {
  Variables: {
    db: Db;
    config: AppConfig;
    user: SessionUser | null;
  };
};

export type AppContext = Context<AppEnv>;
