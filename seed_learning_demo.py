"""Seed a themed learning catalogue: collections by genre, readable books with a
PDF and generated cover, a quiz on each book, related books and outside links.

Run (after `manage.py migrate`):
    python manage.py shell -c "exec(open('seed_learning_demo.py', encoding='utf-8').read())"

Idempotent: books, authors and collections are matched by title/name; quizzes,
links and collection membership are rebuilt on every run, existing PDFs/covers are
kept. All stories and lessons are original text written for this demo.
"""
import io
from datetime import date

from django.core.files.base import ContentFile
from PIL import Image, ImageDraw, ImageFont

from store import covers
from store.models import (
    Author, Book, BookLink, Category, Collection, CollectionItem, Quiz, QuizChoice, QuizQuestion,
)


def Q(text, right, w1, w2, w3, why):
    return {"text": text, "choices": [right, w1, w2, w3], "why": why}


# ---------------------------------------------------------------------------
# Catalogue: collections -> books -> chapters, quiz, related books, links
# ---------------------------------------------------------------------------
COLLECTIONS = [
    {
        "title": "Education",
        "tagline": "Learn the skills behind the screen, the wallet and the brain.",
        "description": "Four short courses with a quiz after each: programming, the internet, "
        "money and how to study. Read, test yourself, then follow the links to go deeper.",
        "price": "34.99", "is_open": False, "is_featured": True,
        "books": [
            {
                "title": "Python in an Afternoon", "author": "Meera Nair", "price": "9.99",
                "description": "Variables, lists, loops and functions - the core of Python, explained in plain words with a quiz at the end.",
                "chapters": [
                    ("Variables and types", "A variable is a name that points to a value. In Python you create one by assigning: age = 30. Python works out the type itself: whole numbers are int, decimals are float, text is str and True or False are bool. Names are case-sensitive, so Age and age are different variables. Use type(age) to ask Python what type a value has."),
                    ("Lists and loops", "A list holds several values in order, written in square brackets, like [3, 5, 8]. The first item sits at index 0, not 1. A for loop repeats a block once for each item: for n in numbers: print(n). Indentation matters in Python, because the indented lines are the body of the loop. Use len(numbers) to count the items."),
                    ("Functions", "A function packages code you want to reuse. Define one with def, give it parameters, and send a result back with return: def double(x): return x * 2. Calling double(4) gives 8. A function with no return statement gives back None. Good functions do one job and have a clear name."),
                ],
                "quiz": [
                    Q("Which type does Python give the value 3.14?", "float", "int", "str", "bool", "Numbers with a decimal point are floats; whole numbers are ints."),
                    Q("What is the index of the FIRST item in a Python list?", "0", "1", "-1", "first", "Python counts from zero, so the first item is at index 0."),
                    Q("Which keyword defines a function?", "def", "function", "fun", "define", "Functions start with def, then a name and parameters."),
                    Q("What does a function without a return statement give back?", "None", "0", "An empty string", "An error", "With no return, Python hands back the special value None."),
                ],
                "related": ["How the Internet Works", "Brains and Learning"],
                "links": [
                    ("The official Python tutorial", "https://docs.python.org/3/tutorial/", "article", "Free, thorough and written by the language's maintainers."),
                    ("Intro to programming (Khan Academy)", "https://www.khanacademy.org/computing/intro-to-programming", "course", "Interactive lessons for complete beginners."),
                ],
            },
            {
                "title": "How the Internet Works", "author": "Daniel Okafor", "price": "11.50",
                "description": "From packets to DNS to HTTPS: what really happens when you open a web page.",
                "chapters": [
                    ("Addresses and packets", "Every device on the internet has an IP address, like a postal address. Data is not sent as one big piece. It is cut into small packets, each labelled with where it came from and where it is going. Packets can travel by different routes and are put back in order when they arrive."),
                    ("Names and DNS", "People prefer names such as example.com to numbers. The Domain Name System, or DNS, works like a phone book: your computer asks a DNS server for the IP address that matches a name, then connects to that address. DNS answers are cached for a while so repeat visits are quick."),
                    ("Browsers and servers", "When you open a web page, your browser sends an HTTP request to a server. The server replies with a status code and the page. 200 means success, 404 means not found and 500 means the server hit an error. HTTPS is HTTP protected by encryption, so others on the network cannot read it."),
                ],
                "quiz": [
                    Q("Why is data sent as small packets?", "Each piece can take its own route and be reassembled", "Computers cannot store large files", "It makes downloads slower on purpose", "Packets are encrypted by default", "Packets can use different routes and are put back in order on arrival."),
                    Q("What does DNS do?", "Turns names into IP addresses", "Encrypts web traffic", "Stores your passwords", "Speeds up your Wi-Fi", "DNS is the internet's phone book for names and addresses."),
                    Q("Which HTTP status code means 'not found'?", "404", "200", "500", "301", "200 is success, 404 is not found and 500 is a server error."),
                    Q("What does the S in HTTPS add?", "Encryption", "Speed", "Colour", "Caching", "HTTPS is HTTP protected by encryption."),
                ],
                "related": ["Python in an Afternoon"],
                "links": [
                    ("Learn web development (MDN)", "https://developer.mozilla.org/en-US/docs/Learn", "course", "A free, well-maintained curriculum for the web."),
                    ("Domain Name System", "https://en.wikipedia.org/wiki/Domain_Name_System", "article", "How name lookups are organised worldwide."),
                ],
            },
            {
                "title": "Money Basics", "author": "Priya Raman", "price": "8.99",
                "description": "Saving, interest and risk - the three ideas that make every other money decision easier.",
                "chapters": [
                    ("Pay yourself first", "Saving works best when it is automatic. Move a fixed share of your income into savings on payday, before you spend on anything else. A common starting rule is 50/30/20: about half for needs, thirty percent for wants, and twenty percent for savings and paying off debt. Build an emergency fund of three to six months of expenses first."),
                    ("Interest", "Interest is the price of money. Simple interest is paid only on the original amount. Compound interest is paid on the amount plus the interest already earned, so growth speeds up over time. Rs 10,000 at 10 percent a year becomes Rs 11,000 after one year and Rs 12,100 after two. Starting early matters more than starting big."),
                    ("Risk and diversification", "Investments that can earn more usually carry more risk of loss. Diversification means spreading your money across different kinds of investments so one bad result does not sink everything. Never invest money you will need within a few years, and be wary of anyone promising high returns with no risk."),
                ],
                "quiz": [
                    Q("In the 50/30/20 rule, what share goes to savings and debt repayment?", "20%", "50%", "30%", "10%", "Half for needs, thirty percent for wants and twenty percent for saving and debt."),
                    Q("Rs 10,000 earns 10% compound interest a year. How much is it after two years?", "Rs 12,100", "Rs 11,000", "Rs 12,000", "Rs 12,500", "Year one gives 11,000; year two earns 10% of 11,000, so 12,100."),
                    Q("What is diversification?", "Spreading money across different investments", "Putting everything in the best performer", "Keeping all money in cash", "Borrowing to invest", "Spreading money means one bad result does not sink everything."),
                    Q("How big should a starter emergency fund be?", "3 to 6 months of expenses", "One week of expenses", "A single month's salary", "Whatever is left over", "Three to six months covers most job or health surprises."),
                ],
                "related": ["Small Steps, Big Habits"],
                "links": [
                    ("Compound interest", "https://en.wikipedia.org/wiki/Compound_interest", "article", "The maths behind growth that speeds up."),
                    ("Personal finance (Khan Academy)", "https://www.khanacademy.org/college-careers-more/personal-finance", "course", "Budgeting, saving and investing basics."),
                ],
            },
            {
                "title": "Brains and Learning", "author": "Hannah Lindqvist", "price": "12.99",
                "description": "How memory really works, and the study habits that make knowledge stick.",
                "chapters": [
                    ("Spaced repetition", "We forget fast right after learning, and the forgetting slows with each review. Reviewing material just as it starts to fade, with gaps that grow from a day to a week to a month, locks it in far better than one long session. Short, spread-out practice beats cramming."),
                    ("Active recall", "Re-reading feels productive but mostly builds familiarity. Testing yourself - closing the book and writing down what you remember - forces your brain to retrieve the memory, and retrieval is what strengthens it. Flashcards and practice questions are simple ways to do this."),
                    ("Sleep and focus", "Sleep is when the brain consolidates the day's learning, so cutting sleep to study more usually backfires. Work in focused blocks of about 25 to 50 minutes with a short break, and keep your phone out of reach: even a silent phone nearby pulls at your attention."),
                ],
                "quiz": [
                    Q("What is spaced repetition?", "Reviewing material at growing intervals", "Reading everything twice in one night", "Studying only before exams", "Memorising in a single long session", "Reviews spaced a day, a week and a month apart lock memories in."),
                    Q("Which habit strengthens memory the most?", "Testing yourself", "Re-reading", "Highlighting", "Copying your notes", "Retrieving a memory is what strengthens it."),
                    Q("When does the brain consolidate what you learned?", "During sleep", "While scrolling", "During a snack", "Only in the morning", "Sleep consolidates the day's learning."),
                    Q("About how long should a focused study block be?", "25 to 50 minutes", "5 minutes", "3 hours", "All day", "Short focused blocks with breaks keep attention high."),
                ],
                "related": ["Small Steps, Big Habits", "Calm Mind, Clear Day"],
                "links": [
                    ("Spaced repetition", "https://en.wikipedia.org/wiki/Spaced_repetition", "article", "The idea behind flashcard apps."),
                    ("The testing effect", "https://en.wikipedia.org/wiki/Testing_effect", "article", "Why quizzing yourself beats re-reading."),
                ],
            },
        ],
    },
    {
        "title": "Thriller",
        "tagline": "Locked rooms, silent signals and a ledger with missing pages.",
        "description": "Three short, original thrillers. Each ends with a quiz that checks how closely you read the clues.",
        "price": "19.99", "is_open": False, "is_featured": True,
        "books": [
            {
                "title": "The Last Train to Halden", "author": "Rowan Vale", "price": "7.99",
                "description": "A witness, a locked compartment and three passengers who all saw nothing.",
                "chapters": [
                    ("The 11:40", "Inspector Mira Sol boarded the 11:40 night train to Halden to bring home a witness, Edmund Pryce, who had promised to name the people behind a warehouse fire. By midnight the carriage lights flickered. At 12:15 Pryce's compartment was locked from the inside, and nobody answered her knock."),
                    ("Three passengers", "The conductor, Ines, swore nobody had passed her. Three passengers shared the carriage: a student with a violin case, an elderly woman knitting a red scarf, and a salesman in a coat that was soaking wet. Mira frowned. The night was dry and the platform had a roof."),
                    ("The window", "Mira forced the door. Pryce lay unconscious but alive, and the window was unlatched. On the narrow ledge outside she found a scrap of wet wool. The train had crossed the river bridge at 12:10, when spray soaked everything. Someone had climbed along the roof and in through the window - and only one coat matched."),
                ],
                "quiz": [
                    Q("What time did the train to Halden leave?", "11:40", "10:15", "12:15", "11:00", "The story opens with Mira boarding the 11:40."),
                    Q("Whose coat was wet although the night was dry?", "The salesman's", "The student's", "The knitter's", "The conductor's", "Mira noticed the salesman's soaking coat."),
                    Q("Where did Mira find a scrap of wet wool?", "On the ledge outside the window", "Under the seat", "In the corridor", "In the conductor's cabin", "It was caught on the ledge outside the unlatched window."),
                    Q("How did Mira work out the culprit got in?", "Along the roof and through the window", "Through the locked door", "With a spare key", "From the next carriage", "The bridge spray, the wool and the unlatched window pointed to the roof."),
                ],
                "related": ["Silent Frequency"],
                "links": [
                    ("The thriller genre", "https://en.wikipedia.org/wiki/Thriller_(genre)", "article", "What makes a story a thriller."),
                    ("Impossible crime fiction", "https://en.wikipedia.org/wiki/Impossible_crime", "article", "The history of locked-room mysteries."),
                ],
            },
            {
                "title": "Silent Frequency", "author": "Mara Ellison", "price": "8.50",
                "description": "A remote weather station, a signal that never changes and a supervisor who says stop.",
                "chapters": [
                    ("4:07", "Radio operator Dev Rao worked alone at a remote weather station. At 4:07 every morning the same signal crackled through the static: three short pulses and one long. He logged it for a week. It never changed, and it never answered when he called back."),
                    ("The tower", "Dev traced the bearing to an abandoned relay tower twelve kilometres north. When he mentioned it, his supervisor, Lena, told him to stop logging and delete his notes. That night he drove out anyway. Inside the tower a generator was running, and on a table lay a notebook full of coordinates."),
                    ("Who is listening", "The coordinates matched the station's own location, with a date a week away. Dev understood: the signal was not meant for him. It was a countdown. He photographed every page, and as headlights swept the tower he turned the generator off - and the long, patient silence began."),
                ],
                "quiz": [
                    Q("At what time did the signal arrive each morning?", "4:07", "3:07", "4:70", "7:04", "Every morning at 4:07."),
                    Q("Which letter do three short pulses and one long pulse spell in Morse code?", "V", "S", "B", "H", "Morse V is dot-dot-dot-dash. S is three dots, B is dash-dot-dot-dot, H is four dots."),
                    Q("How far north was the relay tower?", "Twelve kilometres", "Two kilometres", "Forty kilometres", "Twelve metres", "Dev traced the bearing to a tower twelve kilometres north."),
                    Q("What did Dev find inside the tower?", "A running generator and a notebook of coordinates", "A locked safe", "Another operator asleep", "A broken radio", "A generator hummed and a notebook of coordinates lay on a table."),
                ],
                "related": ["The Last Train to Halden", "The Lighthouse Ledger"],
                "links": [
                    ("Morse code", "https://en.wikipedia.org/wiki/Morse_code", "article", "Dots, dashes and the alphabet they spell."),
                    ("Numbers stations", "https://en.wikipedia.org/wiki/Numbers_station", "article", "Real mystery broadcasts on shortwave radio."),
                ],
            },
            {
                "title": "The Lighthouse Ledger", "author": "Tobias Crane", "price": "9.50",
                "description": "Three missing pages, a vanished keeper and a ship that was never meant to arrive.",
                "chapters": [
                    ("The ledger", "Archivist Nell Harrow found the ledger in the lighthouse at Cape Marrow. Each night's entry listed the ships that passed. But the pages for 14 to 16 October 1987 had been torn out, and the keeper, Alden Birch, had vanished that same week."),
                    ("Blue ink, black ink", "On 13 October the ink changed from blue to black. The last entry read: light failed at 2 am, third ship did not answer. Nell noticed the handwriting leaned the other way. Whoever wrote that line was not the keeper - or the keeper was writing in a hurry, and afraid."),
                    ("The Marigold", "The harbour log showed the cargo ship Marigold lost that same night, heavily insured by its owner, Silas Quill. A lighthouse that goes dark wrecks ships. Nell realised the light had not failed - it had been switched off on purpose, and Alden Birch had run before anyone asked why."),
                ],
                "quiz": [
                    Q("Where did Nell Harrow find the ledger?", "In the lighthouse at Cape Marrow", "In the harbour office", "In Silas Quill's house", "On a ship", "The ledger was kept at the Cape Marrow lighthouse."),
                    Q("Which dates were torn out of the ledger?", "14 to 16 October 1987", "1 to 3 October 1987", "13 October 1987 only", "14 to 16 October 1978", "Those three pages were missing."),
                    Q("What did the last entry say?", "Light failed at 2 am, third ship did not answer", "All quiet tonight", "Storm approaching from the east", "Keeper leaving at dawn", "It recorded the light failing and a ship that stayed silent."),
                    Q("Which ship was lost that night?", "The Marigold", "The Albatross", "The Cape Marrow", "The Silas", "The cargo ship Marigold, insured by Silas Quill."),
                ],
                "related": ["Silent Frequency"],
                "links": [
                    ("How lighthouses work", "https://en.wikipedia.org/wiki/Lighthouse", "article", "Lenses, lamps and the keepers who tended them."),
                    ("Marine insurance", "https://en.wikipedia.org/wiki/Marine_insurance", "article", "Why a lost ship can be worth more than a safe one."),
                ],
            },
        ],
    },
    {
        "title": "Children's Corner",
        "tagline": "Gentle stories that teach sharing, the water cycle and counting.",
        "description": "Three picture-book style stories for young readers, each with a short quiz for grown-ups and kids to do together.",
        "price": "14.99", "is_open": False, "is_featured": True,
        "books": [
            {
                "title": "Pip the Penguin Learns to Share", "author": "Lila Hartwell", "price": "5.99",
                "description": "Pip finds a big silver fish - and has to decide what to do with it.",
                "chapters": [
                    ("A big silver fish", "Pip the penguin was waddling along the ice when he found a big, shiny, silver fish. Wow! He hugged it tight and hid behind an iceberg. This is all mine, thought Pip, and he licked his beak."),
                    ("Hungry Momo", "Soon Momo the seal slid past, tired from a long swim. Her tummy rumbled loudly. Pip, do you have anything to eat? she asked. Pip held the fish tighter. No, he said, and looked at his feet. But his own tummy felt funny, and it was not from hunger."),
                    ("Two halves", "Pip looked at Momo's sad face and made up his mind. Here, he said, and split the fish into two halves. Momo laughed and clapped her flippers. Then she showed Pip her favourite ice slide, and they zoomed down it again and again. Sharing made the fish taste better, and the day twice as fun."),
                ],
                "quiz": [
                    Q("What did Pip find on the ice?", "A big silver fish", "A red ball", "A seashell", "A snowman", "He found a big, shiny, silver fish."),
                    Q("Who was hungry after a long swim?", "Momo the seal", "Pip's mum", "A polar bear", "A whale", "Momo the seal slid past with a rumbling tummy."),
                    Q("What did Pip do in the end?", "Split the fish in two and shared it", "Ate it all himself", "Threw it into the sea", "Hid it again", "He broke the fish into two halves."),
                    Q("What did Pip learn?", "Sharing makes things more fun", "Fish are hard to find", "Seals are fast", "Ice is slippery", "Sharing made the fish taste better and the day more fun."),
                ],
                "related": ["The Little Cloud's Big Journey"],
                "links": [
                    ("Emperor penguins", "https://en.wikipedia.org/wiki/Emperor_penguin", "article", "Real facts about the biggest penguins."),
                    ("Seals", "https://en.wikipedia.org/wiki/Pinniped", "article", "Seals, sea lions and walruses."),
                ],
            },
            {
                "title": "The Little Cloud's Big Journey", "author": "Anand Verma", "price": "6.49",
                "description": "Follow Nimbo the cloud around the water cycle, from the sea to the sky and back again.",
                "chapters": [
                    ("Up from the sea", "Nimbo began as tiny drops of water in the sea. The warm Sun heated the water, and the drops turned into invisible vapour and floated up, up, up. Scientists call this evaporation. Nimbo felt light as a feather."),
                    ("A cloud is born", "High in the sky the air was cold. The vapour cooled and turned back into tiny droplets, and thousands of them huddled together to make a fluffy cloud. That is called condensation. Nimbo looked down and waved at the world below."),
                    ("Rain and rivers", "As more droplets joined Nimbo, he grew heavy, and the drops fell as rain. The rain filled streams, the streams ran into rivers, and the rivers carried Nimbo home to the sea. Then the Sun smiled, and the journey began all over again."),
                ],
                "quiz": [
                    Q("What heats the sea water so it rises as vapour?", "The Sun", "The Moon", "The wind", "A boat", "The warm Sun turns water into vapour."),
                    Q("What is it called when vapour cools into droplets?", "Condensation", "Evaporation", "Rainbow", "Freezing", "Condensation makes the droplets of a cloud."),
                    Q("What falls from a heavy cloud?", "Rain", "Leaves", "Sand", "Stars", "Heavy clouds release rain."),
                    Q("Where does the rain water finally end up?", "Back in the sea", "On the Moon", "In a cave forever", "In the clouds only", "Streams and rivers carry it home to the sea."),
                ],
                "related": ["Pip the Penguin Learns to Share", "Zara and the Number Garden"],
                "links": [
                    ("The water cycle", "https://en.wikipedia.org/wiki/Water_cycle", "article", "Evaporation, condensation and precipitation explained."),
                    ("Weather for kids (NASA)", "https://climatekids.nasa.gov/", "course", "Games and facts about weather and climate."),
                ],
            },
            {
                "title": "Zara and the Number Garden", "author": "Keiko Ota", "price": "5.49",
                "description": "Counting flowers and spotting shapes in a garden where everything is a number.",
                "chapters": [
                    ("Counting flowers", "Zara loved her garden. One, two, three sunflowers stood tall by the fence. Four, five, six, seven, eight - five tulips danced in a row beside them. And two rose bushes smelled sweet by the gate. How many flowers could Zara count altogether? Three and five and two. Ten!"),
                    ("Shapes everywhere", "In the middle of the garden was a round pond, a perfect circle. The flower bed had four equal sides - a square. And the little shed had a roof like a triangle, with three corners and three sides. Zara drew each shape in the soil with a stick."),
                    ("Sharing the harvest", "At sunset Zara picked her ten flowers and made two bunches of five. One was for Grandma and one was for her friend Ravi. Two bunches of five make ten, she said proudly. Counting, Zara decided, was the best kind of magic."),
                ],
                "quiz": [
                    Q("How many sunflowers stood by the fence?", "3", "5", "2", "10", "One, two, three sunflowers."),
                    Q("How many flowers did Zara count altogether?", "10", "8", "5", "3", "Three sunflowers, five tulips and two roses make ten."),
                    Q("What shape was the pond?", "A circle", "A square", "A triangle", "A star", "The pond was round - a perfect circle."),
                    Q("What shape was the shed's roof?", "A triangle", "A circle", "A square", "A heart", "A triangle has three corners and three sides."),
                ],
                "related": ["The Little Cloud's Big Journey"],
                "links": [
                    ("Counting and shapes (Khan Academy Kids)", "https://learn.khanacademy.org/khan-academy-kids/", "course", "Free early learning activities."),
                    ("Basic shapes", "https://en.wikipedia.org/wiki/Shape", "article", "Circles, squares, triangles and more."),
                ],
            },
        ],
    },
    {
        "title": "Personal Growth",
        "tagline": "Tiny habits, a calmer mind and a stronger voice.",
        "description": "Three practical guides to changing how you work and feel, each with a quiz to check the ideas stuck.",
        "price": "24.99", "is_open": False, "is_featured": False,
        "books": [
            {
                "title": "Small Steps, Big Habits", "author": "Arjun Mehta", "price": "10.99",
                "description": "Why tiny, easy actions beat big resolutions - and how to build habits that last.",
                "chapters": [
                    ("Start tiny", "Big goals fail because they rely on motivation, and motivation comes and goes. Shrink the habit until you cannot say no: two push-ups, one page, one minute of tidying. Once starting is easy, you will often do more - and even when you do not, you kept the habit alive."),
                    ("Anchor it", "Attach a new habit to something you already do every day. This is habit stacking: after I pour my coffee, I will write one sentence in my journal. The old habit is the cue, so you do not have to remember. Pick an anchor that is steady, like brushing teeth or boiling the kettle."),
                    ("Track and celebrate", "Mark an X on a calendar each day you do the habit. The chain of Xs becomes its own reward. Everyone misses a day, so follow one rule: never miss twice. After you finish, celebrate for a moment - a smile, a fist pump - so your brain links the habit with feeling good."),
                ],
                "quiz": [
                    Q("What does 'start tiny' mean?", "Shrink the habit until it is too easy to refuse", "Wait until you feel motivated", "Set the biggest goal possible", "Start only on Mondays", "A tiny habit survives even bad days."),
                    Q("What is habit stacking?", "Attaching a new habit to an existing one", "Doing five habits at once", "Replacing old habits with chores", "Writing habits on sticky notes", "The existing habit becomes the cue for the new one."),
                    Q("What does 'never miss twice' mean?", "One missed day is fine, but get back on the next day", "Never skip any day", "Only do the habit twice a week", "Stop after missing twice", "A single slip does not break a habit; two in a row can."),
                    Q("Which is the best anchor for a new habit?", "Something steady you already do daily", "Something you do rarely", "A mood", "A weekend plan", "A steady daily routine gives a reliable cue."),
                ],
                "related": ["Calm Mind, Clear Day", "Brains and Learning"],
                "links": [
                    ("Habit", "https://en.wikipedia.org/wiki/Habit", "article", "How habits form in the brain."),
                    ("Habit tracking basics", "https://en.wikipedia.org/wiki/Self-monitoring", "article", "Why tracking your behaviour changes it."),
                ],
            },
            {
                "title": "Calm Mind, Clear Day", "author": "Sofia Brandt", "price": "9.99",
                "description": "Breathing, single-tasking and an evening routine for a steadier mind.",
                "chapters": [
                    ("Breathe", "When your mind races, slow your breath. Try box breathing: breathe in for four counts, hold for four, breathe out for four, hold for four. Repeat for a minute or two. Slow, even breaths tell your body it is safe, and your heart rate and thoughts settle."),
                    ("One thing at a time", "Multitasking is really rapid switching between tasks, and every switch costs time and focus. Pick one task, silence notifications and work on it for a set block. When a stray thought pops up, jot it on a list and return. You will finish sooner and with fewer mistakes."),
                    ("Evening wind-down", "Switch screens off thirty to sixty minutes before bed, because bright light tells your brain it is daytime. Write down your top three tasks for tomorrow so they stop circling in your head. A short, regular routine teaches your body when it is time to sleep."),
                ],
                "quiz": [
                    Q("In box breathing, how long do you breathe in?", "Four counts", "One count", "Ten counts", "As long as possible", "In for four, hold for four, out for four, hold for four."),
                    Q("What is multitasking really?", "Rapid switching between tasks", "Doing two things perfectly at once", "A sign of a strong memory", "A faster way to finish", "Each switch costs time and focus."),
                    Q("What should you do with a stray thought while working?", "Jot it on a list and return to the task", "Follow it immediately", "Ignore your work", "Check your phone", "Capturing it frees you to stay focused."),
                    Q("When should screens go off before bed?", "30 to 60 minutes before", "Right at bedtime", "Never", "Two minutes before", "Bright light tells the brain it is still daytime."),
                ],
                "related": ["Small Steps, Big Habits"],
                "links": [
                    ("Mindfulness", "https://en.wikipedia.org/wiki/Mindfulness", "article", "Attention practices and what research says."),
                    ("Sleep hygiene", "https://en.wikipedia.org/wiki/Sleep_hygiene", "article", "Habits that support good sleep."),
                ],
            },
            {
                "title": "Speak with Confidence", "author": "Imran Qureshi", "price": "10.49",
                "description": "A simple structure, a steady voice and the power of the pause.",
                "chapters": [
                    ("One message", "Before you speak, decide on the one thing you want the audience to remember. Write it as a single sentence. Every story, fact and joke should support it, and anything that does not can be cut. A clear message calms your nerves because you always know where you are going."),
                    ("A simple structure", "Use three parts: an opening that grabs attention, three main points, and a close that repeats your message and asks for action. Three points are easy to remember for you and for listeners. Signpost as you go: first, second, finally."),
                    ("Voice and pause", "Most nervous speakers rush. Slow down, breathe and use pauses instead of filler words like um. A pause makes you sound thoughtful and gives people time to absorb a point. Practise aloud, standing up, at least three times, ideally recording yourself."),
                ],
                "quiz": [
                    Q("What should you decide before you speak?", "The one message you want remembered", "The longest possible speech", "Which jokes are funniest", "How fast you can talk", "A single clear message keeps everything focused."),
                    Q("How many main points does the simple structure use?", "Three", "One", "Seven", "Ten", "Opening, three main points and a close."),
                    Q("What can replace filler words like 'um'?", "A pause", "Talking faster", "Louder volume", "More slides", "A pause sounds thoughtful and lets points sink in."),
                    Q("How should you practise?", "Aloud, standing up, several times", "Silently in your head once", "Only on the day", "By reading slides", "Practising aloud shows you what actually works."),
                ],
                "related": ["Small Steps, Big Habits"],
                "links": [
                    ("Public speaking", "https://en.wikipedia.org/wiki/Public_speaking", "article", "A short history and the key techniques."),
                    ("Toastmasters", "https://www.toastmasters.org/", "course", "A club network for practising speeches."),
                ],
            },
        ],
    },
    {
        "title": "Free Starter Shelf",
        "tagline": "Free to read for every signed-in member - no purchase needed.",
        "description": "Two free samplers, one for learners and one for bedtime, so you can try the reader and the quizzes.",
        "price": "0", "is_open": True, "is_featured": True,
        "books": [
            {
                "title": "Study Smarter: 10 Quick Tips", "author": "Hannah Lindqvist", "price": "0",
                "description": "A free pocket guide to studying better, in ten tips you can use today.",
                "chapters": [
                    ("Tips 1 to 4", "One: study in short blocks with breaks. Two: test yourself instead of re-reading. Three: put your phone in another room. Four: start with the hardest subject while your mind is fresh. Small changes to how you study often beat studying for longer."),
                    ("Tips 5 to 8", "Five: teach the idea to someone else, or to the wall. Six: spread your revision over several days. Seven: sleep properly before an exam. Eight: write questions as you read, and answer them tomorrow. Explaining things in your own words shows what you do not yet understand."),
                    ("Tips 9 and 10", "Nine: keep a simple plan of what to study each day, and tick it off. Ten: be kind to yourself. Everyone has a bad study day, and the next one is a fresh start. Consistent, imperfect practice beats a perfect plan you never follow."),
                ],
                "quiz": [
                    Q("What is the better way to check what you know?", "Test yourself", "Re-read the chapter", "Highlight more", "Study for longer", "Testing yourself exposes gaps and strengthens memory."),
                    Q("Where should your phone be while you study?", "In another room", "On the desk", "In your hand", "Next to your pillow", "Even a silent phone nearby pulls your attention."),
                    Q("What does explaining an idea to someone else show?", "What you do not yet understand", "How loud you are", "That you can skip it", "Nothing useful", "Gaps appear when you try to explain it simply."),
                ],
                "related": ["Brains and Learning"],
                "links": [
                    ("Learning how to learn (Coursera)", "https://www.coursera.org/learn/learning-how-to-learn", "course", "A popular free course on study techniques."),
                ],
            },
            {
                "title": "A Bedtime Story Sampler", "author": "Lila Hartwell", "price": "0",
                "description": "A free short story to read aloud: The Moon and the Mouse.",
                "chapters": [
                    ("The Moon and the Mouse", "One night a little mouse named Tilly looked up and saw the big round moon. It is so lonely up there, she said. So she climbed the tallest haystack and stretched her paws as high as she could. I will keep you company, she whispered. The moon glowed a little brighter."),
                    ("The long way home", "Tilly was so busy waving that she forgot the way home. The moon saw and shone a silver path across the field. Tilly followed it past the old oak and the sleepy pond, until she reached her cosy nest. Thank you, moon, she yawned."),
                    ("Goodnight", "Tilly curled up in her nest. Through a gap in the roof she could still see the moon smiling. She was not afraid of the dark any more, because she knew a friend was keeping watch. Goodnight, moon, she whispered. Goodnight, Tilly. And both of them fell asleep."),
                ],
                "quiz": [
                    Q("What was the little mouse called?", "Tilly", "Momo", "Pip", "Nimbo", "The mouse was Tilly."),
                    Q("Where did Tilly climb to wave at the moon?", "The tallest haystack", "A tall tree", "The roof", "A hill of snow", "She climbed the tallest haystack."),
                    Q("How did the moon help Tilly get home?", "It shone a silver path", "It fell down", "It turned into a lamp", "It called her name", "The moon lit a silver path across the field."),
                ],
                "related": ["Pip the Penguin Learns to Share"],
                "links": [
                    ("The Moon", "https://en.wikipedia.org/wiki/Moon", "article", "Facts about our nearest neighbour in space."),
                ],
            },
        ],
    },
]


# ---------------------------------------------------------------------------
# Generators
# ---------------------------------------------------------------------------
W, H = 820, 1100
TITLE_F = ImageFont.load_default(size=44)
HEAD_F = ImageFont.load_default(size=34)
BODY_F = ImageFont.load_default(size=27)
SMALL_F = ImageFont.load_default(size=22)


def wrap(draw, text, font, max_w):
    lines, line = [], ""
    for word in text.split():
        trial = (line + " " + word).strip()
        if draw.textlength(trial, font=font) > max_w:
            lines.append(line)
            line = word
        else:
            line = trial
    lines.append(line)
    return lines


def draw_block(d, text, font, x, y, max_w, fill, gap=40):
    for ln in wrap(d, text, font, max_w):
        d.text((x, y), ln, fill=fill, font=font)
        y += gap
    return y


def make_pdf(book):
    pages = []

    def page():
        im = Image.new("RGB", (W, H), "white")
        return im, ImageDraw.Draw(im)

    im, d = page()  # title page
    y = draw_block(d, book["title"], TITLE_F, 70, 220, W - 140, (25, 25, 35), 58)
    d.text((70, y + 16), f"by {book['author']}", fill=(110, 110, 120), font=HEAD_F)
    draw_block(d, book["description"], BODY_F, 70, y + 100, W - 140, (70, 70, 80))
    d.text((70, H - 90), "Vaasi demo edition - original text", fill=(150, 150, 160), font=SMALL_F)
    pages.append(im)

    for n, (heading, text) in enumerate(book["chapters"], 1):
        im, d = page()
        d.text((70, 70), book["title"], fill=(150, 150, 160), font=SMALL_F)
        d.text((70, 150), f"Chapter {n}", fill=(120, 80, 200), font=SMALL_F)
        y = draw_block(d, heading, HEAD_F, 70, 190, W - 140, (25, 25, 35), 46)
        draw_block(d, text, BODY_F, 70, y + 30, W - 140, (40, 40, 50), 42)
        d.text((W // 2 - 10, H - 70), str(n + 1), fill=(150, 150, 160), font=SMALL_F)
        pages.append(im)

    im, d = page()  # closing page
    d.text((70, 260), "Quiz time!", fill=(25, 25, 35), font=TITLE_F)
    draw_block(
        d,
        "You have finished the book. Open its page in Vaasi and choose 'Take the quiz' "
        "to check what you learned, then explore the related books and links.",
        BODY_F, 70, 340, W - 140, (60, 60, 70), 42,
    )
    pages.append(im)

    buf = io.BytesIO()
    pages[0].save(buf, format="PDF", save_all=True, append_images=pages[1:])
    return ContentFile(buf.getvalue(), name="book.pdf"), len(pages)


# ---------------------------------------------------------------------------
# Load
# ---------------------------------------------------------------------------
today = date.today()
by_title = {}

# One browsable category per collection (Book.category powers the catalogue filter).
CATEGORY_FOR_COLLECTION = {
    "Education": ("Education", 10),
    "Thriller": ("Thriller", 20),
    "Children's Corner": ("Children", 30),
    "Personal Growth": ("Personal Growth", 40),
    "Free Starter Shelf": ("Free", 50),
}
categories = {}
for cname, order in CATEGORY_FOR_COLLECTION.values():
    cat, _ = Category.objects.get_or_create(name=cname, defaults={"sort_order": order})
    categories[cname] = cat

for spec in COLLECTIONS:
    for b in spec["books"]:
        author, _ = Author.objects.get_or_create(name=b["author"])
        book, created = Book.objects.get_or_create(
            title=b["title"],
            defaults=dict(
                author=author, price=b["price"], published=today, in_stock=True,
                description=b["description"], is_published=True,
            ),
        )
        book.category = categories[CATEGORY_FOR_COLLECTION[spec["title"]][0]]
        if not book.cover_image:
            book.cover_image.save("cover.webp", covers.render_book_cover(b["title"], b["author"]), save=False)
        if not book.pdf_file:
            pdf, pages = make_pdf(b)
            book.pdf_file.save("book.pdf", pdf, save=False)
            book.page_count = pages
        book.save()
        by_title[b["title"]] = book

        quiz, _ = Quiz.objects.get_or_create(
            book=book,
            defaults=dict(title=f"Quiz: {b['title']}", description="Check what you learned.", pass_percent=70),
        )
        quiz.questions.all().delete()
        for qi, q in enumerate(b["quiz"]):
            question = QuizQuestion.objects.create(quiz=quiz, text=q["text"], explanation=q["why"], position=qi)
            choices = list(q["choices"])  # right answer first; rotate so it isn't always "A"
            shift = (qi + len(b["title"])) % len(choices)
            ordered = choices[-shift:] + choices[:-shift] if shift else choices
            for ci, text in enumerate(ordered):
                QuizChoice.objects.create(question=question, text=text, is_correct=(text == q["choices"][0]), position=ci)

        book.links.all().delete()
        for pos, (title, url, kind, desc) in enumerate(b["links"]):
            BookLink.objects.create(book=book, title=title, url=url, kind=kind, description=desc, position=pos)

# related books need every book to exist first
for spec in COLLECTIONS:
    for b in spec["books"]:
        by_title[b["title"]].related_books.set([by_title[t] for t in b["related"] if t in by_title])

for spec in COLLECTIONS:
    fields = {k: spec[k] for k in ("tagline", "description", "price", "is_open", "is_featured")}
    collection, _ = Collection.objects.get_or_create(title=spec["title"], defaults=dict(fields, is_published=True))
    for k, v in fields.items():
        setattr(collection, k, v)
    collection.is_published = True
    if not collection.cover_image:
        collection.cover_image.save("cover.webp", covers.render_collection_cover(spec["title"]), save=False)
    if not collection.promo_image and spec["is_featured"]:
        collection.promo_image.save("promo.webp", covers.render_collection_promo(spec["title"]), save=False)
    collection.save()
    collection.items.all().delete()
    CollectionItem.objects.bulk_create(
        [CollectionItem(collection=collection, book=by_title[b["title"]], position=i) for i, b in enumerate(spec["books"])]
    )

print(
    f"Seeded {Collection.objects.count()} collections, {Book.objects.count()} books, "
    f"{Quiz.objects.count()} quizzes ({QuizQuestion.objects.count()} questions), "
    f"{BookLink.objects.count()} links, {Category.objects.count()} categories."
)
