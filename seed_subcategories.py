"""Add sub-categories to the demo store and file the demo books under them.

Run:  python manage.py shell -c "exec(open('seed_subcategories.py').read())"
Idempotent: sub-categories are matched by (parent, name); a book is only moved when it
currently sits directly under that sub-category's parent (or has no category), so
shelving you've done by hand is never overwritten.
"""
from store.models import Book, Category

# parent name -> [(sub-category, sort_order, [book titles filed under it])]
SUBCATEGORIES = {
    "Education": [
        ("Technology", 10, ["How the Internet Works", "Python in an Afternoon"]),
        ("Finance", 20, ["Money Basics"]),
        ("Science & Learning", 30, ["Brains and Learning"]),
        ("Study Skills", 40, []),
    ],
    "Thriller": [
        ("Mystery", 10, ["The Lighthouse Ledger"]),
        ("Suspense", 20, ["Silent Frequency", "The Last Train to Halden"]),
        ("Crime", 30, []),
    ],
    "Children": [
        ("Picture Books", 10, ["Pip the Penguin Learns to Share", "The Little Cloud's Big Journey"]),
        ("Early Learning", 20, ["Zara and the Number Garden"]),
        ("Bedtime Stories", 30, []),
    ],
    "Personal Growth": [
        ("Mindfulness", 10, ["Calm Mind, Clear Day"]),
        ("Habits & Productivity", 20, ["Small Steps, Big Habits"]),
        ("Communication", 30, ["Speak with Confidence"]),
        ("Confidence", 40, []),
    ],
}

made = moved = 0
for parent_name, subs in SUBCATEGORIES.items():
    parent = Category.objects.filter(name=parent_name, parent__isnull=True).first()
    if parent is None:
        print(f"skip: no top-level category {parent_name!r}")
        continue
    for name, order, titles in subs:
        sub, created = Category.objects.get_or_create(
            parent=parent, name=name, defaults={"sort_order": order}
        )
        made += created
        for title in titles:
            moved += Book.objects.filter(title=title).filter(
                category__isnull=True
            ).update(category=sub) or Book.objects.filter(title=title, category=parent).update(
                category=sub
            )
print(f"{made} sub-categories created, {moved} books shelved under them.")
