"""Generate a real MP4 introductory lesson video for EduSphere Course 1 Lesson 1.1."""

from __future__ import annotations

import pathlib
import subprocess
import tempfile

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_MP4 = REPO_ROOT / "apps" / "api" / "storage" / "videos" / "cloud-intro.mp4"


def render_lesson_video() -> None:
    OUT_MP4.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()

    slides = [
        ("EduSphere Lesson 1.1", "Multi-Service LMS Architecture", "Next.js (:3000)  ->  Express API (:4000)  ->  FastAPI (:8000)"),
        ("PostgreSQL System of Record", "20 Normalized Tables & Row Locks", "SELECT ... FOR UPDATE prevents duplicate attempts"),
        ("Deterministic Grading & Certs", "Basis-Point Math + HMAC-SHA256", "Server verifies 100% completion before issuing"),
    ]

    font_lg = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 52) if pathlib.Path("C:/Windows/Fonts/arialbd.ttf").exists() else ImageFont.load_default()
    font_md = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 32) if pathlib.Path("C:/Windows/Fonts/arial.ttf").exists() else ImageFont.load_default()
    font_sm = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 24) if pathlib.Path("C:/Windows/Fonts/arial.ttf").exists() else ImageFont.load_default()

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = pathlib.Path(tmpdir)
        for idx, (title, subtitle, detail) in enumerate(slides):
            img = Image.new("RGB", (1280, 720), color=(15, 23, 42))
            draw = ImageDraw.Draw(img)
            draw.rounded_rectangle([60, 60, 1220, 660], radius=24, fill=(30, 41, 59), outline=(99, 102, 241), width=4)
            draw.text((120, 180), title, fill=(255, 255, 255), font=font_lg)
            draw.text((120, 280), subtitle, fill=(129, 140, 248), font=font_md)
            draw.text((120, 380), detail, fill=(203, 213, 225), font=font_sm)
            draw.text((120, 560), f"Slide {idx + 1} / {len(slides)}  •  Orion LMS Project 05", fill=(148, 163, 184), font=font_sm)
            img.save(tmp / f"slide_{idx:02d}.png")

        cmd = [
            ffmpeg_exe,
            "-y",
            "-framerate",
            "1/4",
            "-i",
            str(tmp / "slide_%02d.png"),
            "-c:v",
            "libx264",
            "-r",
            "24",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(OUT_MP4),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    print(f"Generated {OUT_MP4} ({OUT_MP4.stat().st_size} bytes)")


if __name__ == "__main__":
    render_lesson_video()
