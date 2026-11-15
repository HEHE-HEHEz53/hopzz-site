"""编曲接口冒烟测试（TestClient，绕过登录依赖）。"""
import os
import sys
from pathlib import Path

STUDIO_SMOKE = "/tmp/studio-smoke"
SERVER_DIR = "/opt/hopzz-studio/server"
sys.path.insert(0, SERVER_DIR)
env_file = Path("/opt/hopzz-studio/.env")
if env_file.is_file():
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip())

os.makedirs(STUDIO_SMOKE, exist_ok=True)
os.environ["STUDIO_ROOT"] = STUDIO_SMOKE
os.environ["DB_PATH"] = "/tmp/studio-smoke/db.sqlite"

from fastapi.testclient import TestClient  # noqa: E402
import app as app_mod  # noqa: E402
import core  # noqa: E402

app_mod.app.dependency_overrides[core.require_auth] = lambda: {"username": "smoke"}
client = TestClient(app_mod.app)

ok = fail = 0


def check(name, condition, extra=""):
    global ok, fail
    if condition:
        ok += 1
        print(f"  ✅ {name} {extra}")
    else:
        fail += 1
        print(f"  ❌ {name} {extra}")


# 在临时工作区自建一个项目（不会碰真实数据）
created = client.post("/api/projects", json={
    "name": "编曲冒烟项目", "type": "music", "modules": ["piano-roll"],
})
check("自建测试项目", created.status_code == 200, f"HTTP {created.status_code}")
project_id = (created.json().get("project") or created.json()).get("id")
client.patch(f"/api/projects/{project_id}", json={
    "modulesData": {"piano-roll": {"bpm": 120, "grid": 32, "parts": [
        {"id": "part-a", "name": "主歌", "notes": [
            {"pitch": 60, "start": 0, "len": 4, "vel": 100},
            {"pitch": 62, "start": 4, "len": 4, "vel": 100},
            {"pitch": 64, "start": 8, "len": 8, "vel": 100},
        ]},
        {"id": "part-b", "name": "副歌", "notes": [
            {"pitch": 67, "start": 0, "len": 8, "vel": 110},
        ]},
    ]}}
})

print("=== 1. 片段池 ===")
r = client.get(f"/api/projects/{project_id}/clips")
data = r.json()
check("GET /clips", r.status_code == 200)
clips = data.get("clips") or []
check("能拿到片段", len(clips) >= 1, f"{len(clips)} 个")
check("带来源信息", all(c.get("source", {}).get("id") for c in clips))
midi = [c for c in clips if c["kind"] == "midi" and c.get("notes")]
check("MIDI 片段带音符", bool(midi), f"{len(midi)} 个，示例 {len(midi[0]['notes']) if midi else 0} 个音符")
for c in midi[:2]:
    print(f"      {c['label']}: {c['duration']}s, {len(c['notes'])} 音符, key={c['key'][:40]}")

print("=== 2. 保存 / 读取编曲 ===")
item = {
    "id": "a-test-1",
    "key": clips[0]["key"],
    "sourceId": clips[0]["source"]["id"],
    "module": clips[0]["module"],
    "clipId": clips[0]["id"],
    "label": clips[0]["label"],
    "kind": clips[0]["kind"],
    "start": 4.0,
    "duration": 8.0,
}
r = client.post(f"/api/projects/{project_id}/arrangement", json={"items": [item], "bpm": 128})
check("POST /arrangement", r.status_code == 200 and r.json().get("count") == 1)
r = client.get(f"/api/projects/{project_id}/arrangement")
back = r.json()
check("GET 读回", r.status_code == 200 and len(back["items"]) == 1)
check("位置正确", abs(back["items"][0]["start"] - 4.0) < 0.001, f"start={back['items'][0]['start']}")
check("BPM 已写入", back.get("bpm") == 128, f"bpm={back.get('bpm')}")

print("=== 3. 参数校验 ===")
r = client.post(f"/api/projects/{project_id}/arrangement", json={"items": "bad"})
check("items 非数组被拒", r.status_code == 400)
r = client.post(f"/api/projects/{project_id}/arrangement",
                json={"items": [{"id": "x", "module": "not-a-module", "start": 1, "duration": 2}]})
check("未知插件被过滤", r.status_code == 200 and r.json()["count"] == 0)

print("=== 4. 清理测试数据 ===")
r = client.post(f"/api/projects/{project_id}/arrangement", json={"items": []})
check("清空成功", r.status_code == 200 and r.json()["count"] == 0)

print()
print(f"结果：{ok} 通过 / {fail} 失败")
