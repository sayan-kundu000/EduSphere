"""Generate and strictly validate EduSphere's 37-Page Documentation PDF.

Enforces:
- Exactly 37 topics -> 37 pages (1 topic per page)
- Exactly 7 paragraphs per page
- Exactly 17 sentences per paragraph (no stray internal periods/question/exclamation marks)
- Super simple wording with detailed architectural and use-case research
- Post-render PyMuPDF verification confirming exact page count == 37 and no spillover
"""

from __future__ import annotations

import pathlib
import re
import sys

import pymupdf
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from pdf_topics_1_to_10 import TOPICS_1_TO_10
from pdf_topics_11_to_20 import TOPICS_11_TO_20
from pdf_topics_21_to_30 import TOPICS_21_TO_30
from pdf_topics_31_to_37 import TOPICS_31_TO_37

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_PDF = REPO_ROOT / "docs" / "EduSphere_Documentation.pdf"


def sanitize_and_validate_topics(topics: list[dict]) -> list[dict]:
    assert len(topics) == 37, f"Expected 37 topics, found {len(topics)}"

    mismatches: list[str] = []
    for t_idx, topic in enumerate(topics, start=1):
        if len(topic["paragraphs"]) != 7:
            mismatches.append(f"Topic {t_idx}: {len(topic['paragraphs'])} paragraphs")
        for p_idx, sentences in enumerate(topic["paragraphs"], start=1):
            if len(sentences) != 17:
                mismatches.append(f"Topic {t_idx} P{p_idx}: {len(sentences)} sentences")
    assert not mismatches, "Count mismatches:\n" + "\n".join(mismatches)

    cleaned_topics: list[dict] = []
    for t_idx, topic in enumerate(topics, start=1):
        assert topic["number"] == t_idx, f"Topic numbering mismatch at {t_idx}: {topic['number']}"
        paragraphs = topic["paragraphs"]
        assert len(paragraphs) == 7, f"Topic {t_idx} has {len(paragraphs)} paragraphs instead of 7"

        cleaned_paras: list[str] = []
        for p_idx, sentences in enumerate(paragraphs, start=1):
            assert len(sentences) == 17, f"Topic {t_idx} paragraph {p_idx} has {len(sentences)} sentences instead of 17"

            normalized_sentences: list[str] = []
            for s_idx, sent in enumerate(sentences, start=1):
                s = sent.strip()
                if not s.endswith((".", "!", "?")):
                    s = s + "."
                # Strip any accidental internal period/question/exclamation so sentence splitting is unambiguous
                body = s[:-1]
                body = body.replace("e.g.", "for example").replace("i.e.", "that is")
                # Replace decimal points inside numbers cleanly (e.g. 1.5 -> 1 point 5) if any exist
                body = re.sub(r"(\d)\.(\d)", r"\1 point \2", body)
                body = body.replace(".", " ").replace("!", ",").replace("?", ",")
                body = re.sub(r"\s+", " ", body).strip()
                final_sent = body + s[-1]
                normalized_sentences.append(final_sent)

            joined = " ".join(normalized_sentences)
            split_check = re.findall(r"[^.!?]+[.!?]", joined)
            assert len(split_check) == 17, (
                f"Topic {t_idx} paragraph {p_idx} split check returned {len(split_check)} sentences: {joined}"
            )
            cleaned_paras.append(joined)

        cleaned_topics.append({"number": t_idx, "title": topic["title"], "paragraphs": cleaned_paras})

    return cleaned_topics


def draw_page_chrome(canvas, doc) -> None:
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(colors.HexColor("#CBD5E1"))
    canvas.setLineWidth(0.6)
    canvas.line(34, 24, w - 34, 24)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(34, 14, "EduSphere LMS (Orion Project 05)  •  Complete Architecture, Tech Stack & Use-Case Documentation")
    canvas.drawRightString(w - 34, 14, f"Page {doc.page} of 37")
    canvas.restoreState()


def build_pdf(topics: list[dict], out_path: pathlib.Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(out_path),
        pagesize=A4,
        leftMargin=24,
        rightMargin=24,
        topMargin=20,
        bottomMargin=28,
        title="EduSphere Complete Documentation (37 Topics / 37 Pages)",
        author="EduSphere Engineering",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TopicTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=11.5,
        leading=13.5,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=2,
    )
    meta_style = ParagraphStyle(
        "TopicMeta",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=6.8,
        leading=8.2,
        textColor=colors.HexColor("#4F46E5"),
        spaceAfter=4.5,
    )
    para_style = ParagraphStyle(
        "BodyPara",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=6.4,
        leading=7.35,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=3.2,
        alignment=0,
    )

    story = []
    for idx, topic in enumerate(topics):
        story.append(Paragraph(topic["title"], title_style))
        story.append(Paragraph(f"CHAPTER {topic['number']:02d} OF 37  |  7 PARAGRAPHS  |  17 SENTENCES PER PARAGRAPH", meta_style))
        for p_text in topic["paragraphs"]:
            safe_xml = p_text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            story.append(Paragraph(safe_xml, para_style))
        if idx < len(topics) - 1:
            story.append(PageBreak())
        else:
            story.append(Spacer(1, 1))

    doc.build(story, onFirstPage=draw_page_chrome, onLaterPages=draw_page_chrome)


def verify_rendered_pdf(out_path: pathlib.Path, topics: list[dict]) -> None:
    pdf_doc = pymupdf.open(str(out_path))
    try:
        assert len(pdf_doc) == 37, f"Rendered PDF page count mismatch: got {len(pdf_doc)} pages instead of 37!"
        for idx, topic in enumerate(topics):
            page_text = pdf_doc[idx].get_text("text")
            assert topic["title"] in page_text, f"Topic {idx + 1} title missing from page {idx + 1}"
            assert f"Page {idx + 1} of 37" in page_text, f"Footer missing on page {idx + 1}"
            assert f"CHAPTER {idx + 1:02d} OF 37" in page_text, f"Chapter tag missing on page {idx + 1}"
    finally:
        pdf_doc.close()


def main() -> None:
    all_topics = TOPICS_1_TO_10 + TOPICS_11_TO_20 + TOPICS_21_TO_30 + TOPICS_31_TO_37
    cleaned = sanitize_and_validate_topics(all_topics)
    build_pdf(cleaned, OUT_PDF)
    verify_rendered_pdf(OUT_PDF, cleaned)
    print(f"VERIFIED: {OUT_PDF} -> 37 pages, 37 topics, 259 paragraphs, 4403 sentences ({OUT_PDF.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
