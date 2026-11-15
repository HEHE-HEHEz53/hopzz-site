"""插件宿主 API 冒烟测试（在服务器本机用 TestClient，绕过登录依赖）。"""
import json
import os
import sys
from pathlib import Path

STUDIO_SMOKE = "/tmp/studio-smoke"
SERVER_DIR = "/opt/hopzz-studio/server"
sys.path.insert(0, SERVER_DIR)

# 加载 .env
env_file = Path("/opt/hopzz-studio/.env")
if env_file.is_file():
    for line in env_file.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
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

ok = 0
fail = 0


def check(name, condition, extra=""):
    global ok, fail
    if condition:
        ok += 1
        print(f"  ✅ {name} {extra}")
    else:
        fail += 1
        print(f"  ❌ {name} {extra}")


print("=== 1. 插件注册表 ===")
r = client.get("/api/plugins")
data = r.json()
check("GET /api/plugins", r.status_code == 200 and data.get("count", 0) >= 10,
      f"共 {data.get('count')} 个插件")
caps = set()
for plugin in data.get("plugins", []):
    caps.update(plugin.get("capabilities") or [])
check("能力声明齐全", {"clips", "audio", "delivery"} <= caps, f"{sorted(caps)}")

print("=== 2. 任意类型装任意插件 ===")
r = client.post("/api/projects", json={
    "name": "插件测试项目", "type": "story",
    "modules": ["piano-roll", "sections", "finish", "audio"],
})
check("故事项目装了钢琴卷帘/成品插件", r.status_code == 200, f"HTTP {r.status_code}")
project = r.json().get("project") or r.json()
pid = project.get("id")
print(f"     项目 ID: {pid}, 模块: {project.get('modules')}")
check("模块没有被类型过滤",
      {"piano-roll", "sections", "finish", "audio"} <= set(project.get("modules") or []))

print("=== 3. 控制台聚合 ===")
r = client.patch(f"/api/projects/{pid}", json={
    "modulesData": {
        "piano-roll": {"bpm": 120, "parts": [
            {"id": "p1", "name": "主歌", "notes": [{"start": 0, "len": 4}, {"start": 8, "len": 4}]},
            {"id": "p2", "name": "副歌", "notes": [{"start": 0, "len": 8}]},
        ]},
        "sections": {"blocks": [{"id": "s1", "name": "前奏", "start": 0, "len": 4}]},
        "finish": {"audio": "finish/out.mp3", "duration": 30},
    }
})
check("写入插件数据", r.status_code == 200, f"HTTP {r.status_code}")
r = client.get(f"/api/projects/{pid}/console")
data = r.json()
tracks = data.get("tracks") or []
clips = sum(len(t.get("clips") or []) for t in tracks)
check("GET console", r.status_code == 200 and clips >= 3, f"{len(tracks)} 轨 / {clips} 片段")
check("BPM 与时长", data.get("transport", {}).get("bpm") == 120 and data["transport"]["duration"] > 0,
      json.dumps(data.get("transport"), ensure_ascii=False))
check("片段带跳转目标", all(c.get("module") and c.get("id") for c in (tracks[0]["clips"] if tracks else [])))

r = client.post(f"/api/projects/{pid}/console", json={"order": ["sections", "piano-roll"]})
check("保存轨道顺序", r.status_code == 200 and r.json()["console"]["order"] == ["sections", "piano-roll"])

print("=== 4. 消息总线（插件虚拟接口）===")
r = client.post(f"/api/projects/{pid}/bus", json={
    "from": "piano-roll", "to": "sections", "type": "piece.created",
    "payload": {"pieceId": "p1", "bpm": 120},
})
check("POST /bus", r.status_code == 200)
r = client.get(f"/api/projects/{pid}/bus")
check("GET /bus 能读回", len(r.json().get("messages") or []) == 1)
r = client.post(f"/api/projects/{pid}/bus", json={"from": "not-installed", "type": "x"})
check("未安装插件被拒", r.status_code == 400)

print("=== 5. 系统面板 ===")
r = client.get("/api/system")
data = r.json()
check("GET /api/system", r.status_code == 200, f"{len(data.get('services') or [])} 个服务")
check("端口监听探测", any(s.get("listening") for s in data.get("services") or []),
      f"studio 端口 listening={[s['listening'] for s in data.get('services') or [] if s['key']=='studio']}")

print("=== 6. 发布（无必填项）===")
r = client.post("/api/publish", json={})
check("空内容也能发布", r.status_code == 200 and r.json()["entry"]["title"] == "未命名")
entry_id = r.json()["entry"]["id"]
r = client.patch(f"/api/publish/{entry_id}", json={
    "title": "测试发布", "links": [{"label": "官网", "url": "https://hopzz.top"}],
    "body": "正文随便写", "tags": ["测试"],
})
check("PATCH 发布", r.status_code == 200 and r.json()["entry"]["title"] == "测试发布")
r = client.get("/api/publish")
check("GET /api/publish", any(e["id"] == entry_id for e in r.json().get("entries") or []))

print("=== 7. AI 合并多项目 ===")
r2 = client.post("/api/projects", json={"name": "第二个项目", "type": "music", "modules": ["piano-roll"]})
pid2 = (r2.json().get("project") or r2.json()).get("id")
r = client.post("/api/ai/merge-projects", json={"projectIds": [pid, pid2], "name": "合集测试", "useAi": False})
data = r.json()
check("POST /api/ai/merge-projects", r.status_code == 200 and data.get("project"), f"HTTP {r.status_code}")
if r.status_code == 200:
    merged = data["project"]
    check("合并项目模块取并集", {"piano-roll", "sections", "finish"} <= set(merged.get("modules") or []))
    check("报告已生成", len(data.get("report") or "") > 100, f"{len(data.get('report') or '')} 字")
    check("原项目仍存在", client.get(f"/api/projects/{pid}").status_code == 200)

print()
print(f"结果：{ok} 通过 / {fail} 失败")
