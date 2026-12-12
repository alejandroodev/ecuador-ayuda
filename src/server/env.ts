import type { Context } from 'hono';
import type { AppConfig } from './config.js';
import type { Db } from './db/types.js';
import type { FileStore } from './files/store.js';
import type { OrgRole, Role } from '../shared/constants.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/** Quién hace la petición: cuenta, enlaces de gestión que trae y organizaciones a las que pertenece. */
export interface Actor {
  user: SessionUser | null;
  isStaff: boolean;
  isAdmin: boolean;
  /** Hash SHA-256 de cada enlace de gestión enviado en X-Manage-Token. */
  tokenHashes: Set<string>;
  orgs: Map<string, OrgRole>;
}

export type AppEnv = {
  Variables: {
    db: Db;
    config: AppConfig;
    files: FileStore | null;
    user: SessionUser | null;
    actor: Actor | undefined;
  };
};

export type AppContext = Context<AppEnv>;
