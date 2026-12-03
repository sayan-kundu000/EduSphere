"""Build the synchronized EduSphere Website Tour Video (MP4) with male voice narration."""

from __future__ import annotations

import asyncio
import json
import pathlib
import subprocess
import tempfile
import textwrap

import edge_tts
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
CHAPTERS_PATH = REPO_ROOT / "scripts" / "tour_chapters.json"
CLIPS_DIR = pathlib.Path("C:/Users/DELL/.gemini/antigravity/brain/59ebd541-28fe-40d7-af28-9b8175bc0128/scratch/tour_clips")
OUT_VIDEO = REPO_ROOT / "docs" / "media" / "EduSphere_Tour_Video.mp4"
VOICE = "en-US-AndrewNeural"


def get_duration(media_path: pathlib.Path, ffmpeg_exe: str) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(media_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        check=False,
    )
    for line in proc.stderr.splitlines():
        if "Duration:" in line:
            part = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = part.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 10.0


def render_slide_image(chapter: dict, out_png: pathlib.Path) -> None:
    img = Image.new("RGB", (1280, 720), color=(15, 23, 42))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([48, 48, 1232, 672], radius=24, fill=(30, 41, 59), outline=(99, 102, 241), width=4)

    font_xl = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 40) if pathlib.Path("C:/Windows/Fonts/arialbd.ttf").exists() else ImageFont.load_default()
    font_md = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 25) if pathlib.Path("C:/Windows/Fonts/arial.ttf").exists() else ImageFont.load_default()
    font_sm = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 21) if pathlib.Path("C:/Windows/Fonts/arial.ttf").exists() else ImageFont.load_default()

    draw.text((92, 92), chapter["title"], fill=(255, 255, 255), font=font_xl)
    draw.text((92, 152), chapter["subtitle"], fill=(129, 140, 248), font=font_md)

    y = 225
    for bullet in chapter.get("bullets", []):
        wrapped = textwrap.wrap(f"• {bullet}", width=76)
        for line in wrapped:
            draw.text((96, y), line, fill=(226, 232, 240), font=font_sm)
            y += 34
        y += 14

    draw.text((92, 610), "EduSphere • Orion LMS Project 05 • http://localhost:3000", fill=(148, 163, 184), font=font_sm)
    img.save(out_png)


async def generate_tts(chapters: list[dict], workdir: pathlib.Path) -> list[pathlib.Path]:
    audio_files: list[pathlib.Path] = []
    for ch in chapters:
        out_mp3 = workdir / f"{ch['id']}.mp3"
        comm = edge_tts.Communicate(ch["narration"], VOICE, rate="+2%")
        await comm.save(str(out_mp3))
        audio_files.append(out_mp3)
        print(f"Generated male voiceover for {ch['id']} -> {out_mp3.stat().st_size} bytes")
    return audio_files


def main() -> None:
    OUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)
    chapters = json.loads(CHAPTERS_PATH.read_text(encoding="utf-8"))
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = pathlib.Path(tmpdir)
        audio_files = asyncio.run(generate_tts(chapters, tmp))

        segment_paths: list[pathlib.Path] = []
        for idx, ch in enumerate(chapters):
            audio_mp3 = audio_files[idx]
            audio_dur = get_duration(audio_mp3, ffmpeg_exe) + 0.6
            seg_mp4 = tmp / f"seg_{idx:02d}_{ch['id']}.mp4"

            if ch["kind"] == "slide":
                slide_png = tmp / f"{ch['id']}.png"
                render_slide_image(ch, slide_png)
                cmd = [
                    ffmpeg_exe, "-y",
                    "-loop", "1", "-i", str(slide_png),
                    "-i", str(audio_mp3),
                    "-t", f"{audio_dur:.2f}",
                    "-vf", "scale=1280:720,format=yuv420p",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
                    str(seg_mp4),
                ]
            else:
                clip_webm = CLIPS_DIR / f"{ch['id']}.webm"
                if not clip_webm.exists():
                    raise FileNotFoundError(f"Missing recorded browser clip: {clip_webm}")
                clip_dur = max(1.0, get_duration(clip_webm, ffmpeg_exe))
                # Stretch or pad clip cleanly to match exact spoken male narration duration
                speed_factor = min(3.5, max(0.85, audio_dur / clip_dur))
                pad_extra = max(0.5, audio_dur - (clip_dur * speed_factor) + 0.5)
                vf = f"setpts={speed_factor:.4f}*PTS,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,tpad=stop_mode=clone:stop_duration={pad_extra:.2f},format=yuv420p"
                cmd = [
                    ffmpeg_exe, "-y",
                    "-i", str(clip_webm),
                    "-i", str(audio_mp3),
                    "-t", f"{audio_dur:.2f}",
                    "-vf", vf,
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
                    str(seg_mp4),
                ]

            subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            segment_paths.append(seg_mp4)
            print(f"Built synced chapter {ch['id']} ({audio_dur:.1f}s)")

        concat_txt = tmp / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in segment_paths), encoding="utf-8")

        subprocess.run(
            [
                ffmpeg_exe, "-y",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-c", "copy", "-movflags", "+faststart",
                str(OUT_VIDEO),
            ],
            check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )

    total_dur = get_duration(OUT_VIDEO, ffmpeg_exe)
    print(f"SUCCESS: Built {OUT_VIDEO} ({OUT_VIDEO.stat().st_size} bytes, {total_dur:.1f}s)")


if __name__ == "__main__":
    main()
