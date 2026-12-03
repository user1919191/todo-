export const AGENT_HISTORY_MIGRATION = '008_agent_conversation_history';
export const AGENT_HISTORY_SQL = `
CREATE TABLE agent_conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE agent_conversation_entries (
 id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL UNIQUE, user_text TEXT NOT NULL, assistant_text TEXT NOT NULL DEFAULT '',
 provider_name TEXT NOT NULL, model TEXT NOT NULL, state TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT,
 input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, usage_estimated INTEGER NOT NULL DEFAULT 0,
 cost REAL, cost_estimated INTEGER NOT NULL DEFAULT 0, operation_count INTEGER NOT NULL DEFAULT 0, results_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_agent_conversations_updated ON agent_conversations(updated_at DESC,id);
CREATE INDEX idx_agent_entries_conversation ON agent_conversation_entries(conversation_id,id);
`;
export function upgradeAgentHistorySnapshot(database: any) {
  if(database.exec(`SELECT 1 FROM migrations WHERE name='${AGENT_HISTORY_MIGRATION}'`).length)return;
  database.run('BEGIN');
  try{database.exec(AGENT_HISTORY_SQL);database.run('INSERT INTO migrations(name) VALUES (?)',[AGENT_HISTORY_MIGRATION]);database.run('COMMIT');}
  catch(error){database.run('ROLLBACK');throw error;}
}
