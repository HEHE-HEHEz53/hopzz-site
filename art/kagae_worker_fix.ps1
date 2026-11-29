$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\kagae\worker\worker_learn.py'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Rep($old, $new, $label) {
  if ($script:c.Contains($old)) { $script:c = $script:c.Replace($old, $new); "  [OK]   $label" }
  else { "  [SKIP] $label" }
}

Rep @'
def pick_model(conn):
    row = db.fetch_one(conn, "SELECT * FROM models ORDER BY (provider_config_id IS NULL), id LIMIT 1")
    return dict(row) if row else None
'@ @'
PLACEHOLDER_HOSTS = ("example.com", "example.org", "localhost", "127.0.0.1")


def pick_model(conn):
    """优先挑一个真正可用的模型：有供应商、非占位地址、有上游模型名；否则 None 走本地抽取。"""
    rows = db.fetch_all(conn, "SELECT * FROM models ORDER BY id")
    for row in rows:
        if not row["provider_config_id"] or not row["model_identifier"]:
            continue
        provider_row = db.fetch_one(conn, "SELECT base_url FROM provider_configs WHERE id = ? AND enabled = 1",
                                    (row["provider_config_id"],))
        if not provider_row:
            continue
        host = (provider_row["base_url"] or "").lower()
        if any(bad in host for bad in PLACEHOLDER_HOSTS):
            continue
        return dict(row)
    return None
'@ 'pick_model 跳过占位供应商'

Rep @'
        chunk = chunks[processed]
        try:
            if use_model:
                items = model_extract(provider, model_row["model_identifier"], chunk, doc["filename"])
                if not items:
                    items = local_extract(chunk, doc["filename"])
            else:
                items = local_extract(chunk, doc["filename"])
        except Exception as err:
            failures += 1
            log(f"chunk {processed} failed: {err}")
            if failures > MAX_RETRY:
                conn.execute("UPDATE learning_jobs SET status='failed', error_message=?, processed_chunks=?,"
                             " finished_at=datetime('now') WHERE id=?", (str(err)[:300], processed, job_id))
                conn.commit()
                return "failed"
            time.sleep(2)
            continue
'@ @'
        chunk = chunks[processed]
        items = []
        if use_model:
            for attempt in range(MAX_RETRY + 1):
                try:
                    items = model_extract(provider, model_row["model_identifier"], chunk, doc["filename"])
                    break
                except Exception as err:
                    failures += 1
                    log(f"chunk {processed} model attempt {attempt + 1} failed: {str(err)[:160]}")
                    if attempt < MAX_RETRY:
                        time.sleep(2)
            if not items:
                log(f"chunk {processed} fallback to local extraction")
        if not items:
            items = local_extract(chunk, doc["filename"])
'@ '抽取失败降级本地'

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
