"""Give the showcase book the learning extras: chapters, chapter quiz, captions.

Chapters come from the PDF's own outline (its first-level entries), located in
the audiobook and the video in proportion to their page (good enough for a demo;
real books should be timed in the admin). For "Alice's Adventures in Wonderland"
it also adds a quiz whose questions are tagged with their chapter, so readers get
two quick questions at the end of each chapter, and a WebVTT captions track that
names the chapter on screen.

Idempotent: chapters are matched by position (quiz tags survive a re-run), an
existing quiz or captions file is left alone unless --force.

Examples:
    python manage.py seed_learning_demo               # the Alice showcase book
    python manage.py seed_learning_demo --book 38
    python manage.py seed_learning_demo --force       # also replace quiz + captions
"""
import io
import re

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from store.models import Book, Quiz, QuizChoice, QuizQuestion
from store.serializers import replace_chapters

ALICE = "Alice's Adventures in Wonderland"

# (chapter number, question, [choices], index of the right one, explanation)
ALICE_QUESTIONS = [
    (1, "What does Alice follow down the rabbit-hole?",
     ["A White Rabbit with a pocket watch", "The Cheshire Cat", "A talking Dodo"], 0,
     "She sees a White Rabbit take a watch out of its waistcoat-pocket and runs after it."),
    (1, "What is written on the little bottle Alice finds?",
     ["EAT ME", "DRINK ME", "POISON"], 1,
     "The label says DRINK ME; Alice checks it isn't marked poison first, then shrinks."),
    (2, "What is the pool Alice ends up swimming in?",
     ["A garden fountain", "The sea", "Her own tears"], 2,
     "She cried while she was nine feet tall; after shrinking again she falls into her own tears."),
    (2, "Which animal does Alice meet swimming in the pool?",
     ["A Mouse", "A Lobster", "A Turtle"], 0,
     "A Mouse, who takes offence when Alice talks about her cat Dinah."),
    (3, "Who declares that 'Everybody has won, and all must have prizes'?",
     ["The Mouse", "The Dodo", "The Lory"], 1,
     "The Dodo runs the Caucus-race and then decides everyone has won."),
    (3, "What does Alice hand out as the prizes?",
     ["Thimbles", "Comfits from her pocket", "Tarts"], 1,
     "She finds a box of comfits in her pocket; she is given her own thimble back as her prize."),
    (4, "Whom does the White Rabbit mistake Alice for?",
     ["His housemaid, Mary Ann", "The Duchess", "His daughter"], 0,
     "He orders 'Mary Ann' to run home and fetch his gloves and fan."),
    (4, "Who is sent down the chimney to get Alice out of the house?",
     ["Pat", "Bill the Lizard", "The Caterpillar"], 1,
     "Poor Bill goes down the chimney and Alice kicks him straight back up."),
    (5, "Where does Alice find the Caterpillar?",
     ["Sitting on a mushroom", "In the Queen's garden", "At the bottom of the well"], 0,
     "He sits on top of a large mushroom, quietly smoking a long hookah."),
    (5, "What does the mushroom do?",
     ["Sends her to sleep", "One side makes her taller, the other side shorter", "Makes her invisible"], 1,
     "The Caterpillar tells her one side will make her grow taller and the other side shorter."),
    (6, "What does the Duchess's baby turn into?",
     ["A pig", "A frog", "A flamingo"], 0,
     "Alice carries the baby outside and it turns into a pig, which trots off into the wood."),
    (6, "Which animal grins and slowly vanishes, leaving only the grin?",
     ["The March Hare", "The Cheshire Cat", "The Dormouse"], 1,
     "The Cheshire Cat; Alice remarks she has often seen a cat without a grin, but never a grin without a cat."),
    (7, "Who is at the mad tea-party?",
     ["The King, the Queen and the Knave", "The Hatter, the March Hare and the Dormouse", "The Gryphon and the Mock Turtle"], 1,
     "The Hatter and the March Hare have tea, with the Dormouse asleep between them."),
    (7, "Why is it always six o'clock, tea-time, at the party?",
     ["The clock is broken", "Time stopped for the Hatter after a quarrel", "The Queen ordered it"], 1,
     "The Hatter quarrelled with Time, and ever since Time won't do a thing he asks."),
    (8, "What do the players use as croquet mallets?",
     ["Flamingos", "Hedgehogs", "Umbrellas"], 0,
     "Live flamingos are the mallets and live hedgehogs the balls."),
    (8, "What is the Queen of Hearts' favourite order?",
     ["'Bring me tarts!'", "'Off with his head!'", "'Paint the roses red!'"], 1,
     "She settles every difficulty, great or small, with 'Off with his head!'."),
    (9, "Who takes Alice to meet the Mock Turtle?",
     ["The Gryphon", "The Duchess", "The White Rabbit"], 0,
     "The Queen sends the Gryphon to take Alice to hear the Mock Turtle's story."),
    (10, "What dance do the Gryphon and the Mock Turtle show Alice?",
     ["The Caucus-race", "The Lobster Quadrille", "The Hatter's Waltz"], 1,
     "They dance the Lobster Quadrille while the Mock Turtle sings about the whiting and the snail."),
    (11, "Who is on trial for stealing the tarts?",
     ["The Hatter", "The Knave of Hearts", "The Cook"], 1,
     "The Knave of Hearts stands accused; the White Rabbit reads out the charge."),
    (12, "How does the story end?",
     ["Alice becomes queen", "Alice wakes up on the riverbank: it was a dream", "Alice falls back down the rabbit-hole"], 1,
     "The cards fly at her and she wakes with her head in her sister's lap, and tells her the curious dream."),
]


def outline_chapters(pdf_bytes: bytes) -> list[tuple[str, int]]:
    """(title, page) for each first-level entry of the PDF outline below the
    book-title entry, in page order."""
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(pdf_bytes))
    found: list[tuple[int, str, int]] = []  # (depth, title, page)

    def walk(items, depth: int) -> None:
        for item in items:
            if isinstance(item, list):
                walk(item, depth + 1)
                continue
            try:
                page = reader.get_destination_page_number(item)
            except Exception:  # noqa: BLE001 - an outline entry pointing nowhere
                continue
            if page is None:
                continue
            title = re.sub(r"\s+", " ", str(item.title or "")).strip().replace("\ufffd", "'")
            if title:
                found.append((depth, title, page + 1))

    walk(reader.outline, 0)
    if not found:
        return []
    # One top entry (the book itself) with the chapters beneath it: use the level below.
    top = min(d for d, _, _ in found)
    tops = [f for f in found if f[0] == top]
    level = top + 1 if len(tops) == 1 and any(d == top + 1 for d, _, _ in found) else top
    rows = sorted({(p, t) for d, t, p in found if d == level})
    return [(t, p) for p, t in rows]


def vtt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def chapter_captions(chapters: list[dict], duration: float) -> str:
    """A WebVTT track naming each chapter while its part of the video plays."""
    starts = [c for c in chapters if c.get("video_start") is not None]
    lines = ["WEBVTT", ""]
    for i, c in enumerate(starts):
        begin = c["video_start"]
        end = starts[i + 1]["video_start"] if i + 1 < len(starts) else duration
        if end <= begin:
            continue
        lines += [str(i + 1), f"{vtt_time(begin)} --> {vtt_time(end)}", c["title"], ""]
    return "\n".join(lines)


class Command(BaseCommand):
    help = "Seed chapters (from the PDF outline), a chapter quiz and captions for the showcase book."

    def add_arguments(self, parser):
        parser.add_argument("--book", type=int, help="Book id (default: the Alice showcase book).")
        parser.add_argument("--force", action="store_true", help="Replace an existing quiz and captions too.")

    def handle(self, *args, book=None, force=False, **opts):
        b = Book.objects.filter(pk=book).first() if book else Book.objects.filter(title=ALICE).first()
        if b is None:
            raise CommandError("Book not found. Pass --book <id>.")
        if not b.pdf_file:
            raise CommandError(f"{b.title} has no PDF to read chapters from.")

        with b.pdf_file.open("rb") as f:
            located = outline_chapters(f.read())
        if not located:
            raise CommandError(f"{b.title}'s PDF has no outline to take chapters from.")

        # Spread the chapters over the audio and the video by page.
        last = max(b.page_count or 0, located[-1][1], 2)
        audio, video = b.audio_duration or 0, b.video_duration or 0

        def at(page: int, total: int) -> float:
            return round((page - 1) / (last - 1) * total, 1)

        chapters = [
            {
                "title": title,
                "page": page,
                "audio_start": at(page, audio) if audio else None,
                "video_start": at(page, video) if video else None,
            }
            for title, page in located
        ]

        with transaction.atomic():
            replace_chapters(b, chapters)
            rows = list(b.chapters.order_by("position"))
            self.stdout.write(f"{b.title}: {len(rows)} chapters.")

            if b.title == ALICE:
                quiz, created = Quiz.objects.get_or_create(
                    book=b,
                    defaults={
                        "title": "Down the rabbit-hole: how well do you know Wonderland?",
                        "description": "Twenty quick questions, two after most chapters.",
                    },
                )
                if created or force or not quiz.questions.exists():
                    quiz.questions.all().delete()
                    for pos, (num, text, choices, right, why) in enumerate(ALICE_QUESTIONS):
                        chapter = rows[num - 1] if num - 1 < len(rows) else None
                        q = QuizQuestion.objects.create(
                            quiz=quiz, text=text, explanation=why, position=pos, chapter=chapter
                        )
                        QuizChoice.objects.bulk_create(
                            QuizChoice(question=q, text=c, is_correct=i == right, position=i)
                            for i, c in enumerate(choices)
                        )
                    self.stdout.write(f"Quiz: {len(ALICE_QUESTIONS)} chapter-tagged questions.")
                else:
                    self.stdout.write("Quiz already has questions; left alone (use --force to replace).")

        if video and b.has_video and not b.video_url and (force or not b.video_captions):
            vtt = chapter_captions(chapters, float(video))
            b.video_captions.save(f"book-{b.pk}-chapters.vtt", ContentFile(vtt.encode()), save=True)
            self.stdout.write("Captions: chapter titles track saved.")
        self.stdout.write(self.style.SUCCESS("Done."))
