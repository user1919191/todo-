export const REPORTS_MIGRATION='013_reports';
export const REPORTS_SQL=`
CREATE TABLE reports (
 id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN ('week','month')),
 range_from TEXT NOT NULL,range_to TEXT NOT NULL,time_zone TEXT NOT NULL,
 scope_json TEXT NOT NULL,profile_json TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 latest_version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE report_versions (
 id TEXT PRIMARY KEY,report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,created_at TEXT NOT NULL,source TEXT NOT NULL CHECK(source IN ('model','template','edited')),
 facts_hash TEXT NOT NULL,facts_json TEXT NOT NULL,metrics_json TEXT NOT NULL,narrative_json TEXT,markdown TEXT NOT NULL,
 provider_name TEXT,model TEXT,prompt_version INTEGER,input_tokens INTEGER NOT NULL DEFAULT 0,
 output_tokens INTEGER NOT NULL DEFAULT 0,usage_estimated INTEGER NOT NULL DEFAULT 0,cost REAL,edited_from_version INTEGER,
 UNIQUE(report_id,version)
);
CREATE INDEX idx_report_versions_report ON report_versions(report_id,version DESC);
`;
export function upgradeReports(database:any){
 if(database.exec(`SELECT 1 FROM migrations WHERE name='${REPORTS_MIGRATION}'`).length)return;
 database.run('BEGIN');try{database.exec(REPORTS_SQL);database.run('INSERT INTO migrations(name) VALUES (?)',[REPORTS_MIGRATION]);database.run('COMMIT');}
 catch(error){database.run('ROLLBACK');throw error;}
}
