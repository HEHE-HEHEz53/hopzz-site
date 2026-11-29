"""邮件发送：HTML + 纯文本双版本。

KAGAE_MAIL_MODE=log 时只写 logs/mail.log（本地开发）；
=smtp 时走 SMTP。真实发送由 worker_mail 异步执行，这里只提供渲染与直发。
"""
from __future__ import annotations

import smtplib
from datetime import datetime, timezone
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr

from . import config

_SUBJECTS = {
    "register": "验证邮箱，完成 HOPZZ 账户注册",
    "change_email": "验证新邮箱地址",
    "reset_password": "重置 HOPZZ 账户密码",
    "login_alert": "新设备登录提醒",
}


def subject_for(purpose: str) -> str:
    return _SUBJECTS.get(purpose, "HOPZZ 账户安全中心")


def render(purpose: str, code: str = "", link: str = "") -> tuple[str, str]:
    title = subject_for(purpose)
    action = f'验证码：{code}' if code else f'点此继续：{link}'
    text = (
        f"{title}\n\n"
        f"{action}\n\n"
        f"验证码 10 分钟内有效，请勿转告他人。\n"
        f"如果不是你本人操作，忽略本邮件即可。\n\n"
        f"—— HOPZZ 账户安全中心"
    )
    html = f"""<!doctype html>
<html lang="zh-CN"><body style="margin:0;padding:24px;background:#f5f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,'PingFang SC','Microsoft YaHei',sans-serif;color:#1f2329">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:28px 26px;border:1px solid #e6e8eb">
    <p style="margin:0 0 6px;font-size:13px;letter-spacing:.12em;color:#8a9099">HOPZZ 账户安全中心</p>
    <h2 style="margin:0 0 18px;font-size:19px">{title}</h2>
    <p style="margin:0 0 18px;font-size:24px;font-weight:700;letter-spacing:.28em;color:#2f6df6">{code or '·'}</p>
    <p style="margin:0 0 8px;font-size:14px;line-height:1.7">验证码 10 分钟内有效，请勿转告他人。</p>
    <p style="margin:0;font-size:13px;line-height:1.7;color:#8a9099">如果不是你本人操作，忽略本邮件即可。</p>
    <hr style="border:none;border-top:1px solid #eef0f2;margin:22px 0">
    <p style="margin:0;font-size:12px;color:#a8adb5">本邮件由系统自动发送，请勿直接回复。</p>
  </div>
</body></html>"""
    return text, html


def send(to_email: str, purpose: str, code: str = "", link: str = "") -> bool:
    """入口：异步模式下只入队，由 worker_ops 发送。"""
    if config.MAIL_ASYNC:
        try:
            from worker.worker_ops import enqueue

            enqueue(to_email, purpose, code, link)
            return True
        except Exception:
            return False
    return deliver(to_email, purpose, code, link)


def deliver(to_email: str, purpose: str, code: str = "", link: str = "") -> bool:
    """真正发送（worker 也调用它）。"""
    text, html = render(purpose, code, link)
    subject = subject_for(purpose)
    if config.MAIL_MODE == "log":
        config.LOG_DIR.mkdir(parents=True, exist_ok=True)
        with (config.LOG_DIR / "mail.log").open("a", encoding="utf-8") as fh:
            fh.write(
                f"[{datetime.now(timezone.utc).isoformat(timespec='seconds')}] to={to_email} "
                f"purpose={purpose} code={code} link={link}\n"
            )
        return True

    msg = MIMEMultipart("alternative")
    msg["Subject"] = str(Header(subject, "utf-8"))
    msg["From"] = formataddr((config.MAIL_FROM_NAME, config.MAIL_FROM_ADDR))
    msg["To"] = to_email
    msg.attach(MIMEText(text, "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))

    try:
        if config.MAIL_USE_SSL:
            server = smtplib.SMTP_SSL(config.MAIL_HOST, config.MAIL_PORT, timeout=15)
        else:
            server = smtplib.SMTP(config.MAIL_HOST, config.MAIL_PORT, timeout=15)
            server.starttls()
        server.login(config.MAIL_USER, config.MAIL_PASSWORD)
        server.sendmail(config.MAIL_FROM_ADDR, [to_email], msg.as_string())
        server.quit()
        return True
    except Exception:
        return False
