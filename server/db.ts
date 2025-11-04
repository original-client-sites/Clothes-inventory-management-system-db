import { drizzle } from 'drizzle-orm/neon-http';
import { neon, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';

const connectionString = process.env.DATABASE_URL || '';

neonConfig.webSocketConstructor = ws;
neonConfig.fetchConnectionCache = true;

let db: ReturnType<typeof drizzle>;

if (connectionString) {
  const sql = neon(connectionString);
  db = drizzle(sql);
} else {
  const mockSql = (() => {
    const mock: any = async () => ({ rows: [] });
    mock.transaction = async (cb: any) => cb(mock);
    return mock;
  })();
  
  db = drizzle(mockSql as any);
}

export { db };
