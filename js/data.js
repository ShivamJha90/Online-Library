/*
 * ScholarScroll configuration and initial state
 * ---------------------------------------------
 * The live catalog is intentionally absent from this file. Catalog metadata
 * comes from Gutendex at runtime; only user identities, local demo state and
 * the small offline seed snapshots live here.
 *
 * Demo note: passwords are represented by SHA-256 hashes and the demo
 * credentials are intentionally public. This is a static, browser-only
 * demonstration, not a production authentication boundary.
 */
(() => {
  "use strict";

  const DAY_IN_MS = 24 * 60 * 60 * 1000;
  const isoFromNow = (days) => new Date(Date.now() + (days * DAY_IN_MS)).toISOString();
  const dayKey = (value = new Date()) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const dayFromNow = (days) => dayKey(new Date(Date.now() + (days * DAY_IN_MS)));

  /* Minimal snapshots let the dashboard and saved shelf work when Gutendex is
     unreachable. The reader can still fetch the real text when online. */
  const seedBooks = {
    "gutenberg-1342": {
      key: "gutenberg-1342",
      id: 1342,
      source: "gutendex",
      title: "Pride and Prejudice",
      category: "Romance",
      subjects: ["Courtship -- Fiction", "England -- Fiction"],
      languages: ["en"],
      summary: "Elizabeth Bennet and Mr. Darcy navigate pride, prejudice and the expectations of Regency society in this celebrated novel of manners.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/1342",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/1342/pg1342.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    "gutenberg-84": {
      key: "gutenberg-84",
      id: 84,
      source: "gutendex",
      title: "Frankenstein; Or, The Modern Prometheus",
      category: "Science fiction",
      subjects: ["Frankenstein's monster (Fictitious character) -- Fiction"],
      languages: ["en"],
      summary: "Victor Frankenstein creates life from death, then abandons the creature whose loneliness turns into a demand for revenge.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/84",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/84/pg84.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    "gutenberg-35": {
      key: "gutenberg-35",
      id: 35,
      source: "gutendex",
      title: "The Time Machine",
      category: "Science fiction",
      subjects: ["Time travel -- Fiction"],
      languages: ["en"],
      summary: "A Victorian inventor travels to the distant future and discovers a world divided between the Eloi and the Morlocks.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/35",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/35/pg35.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    }
  };

  /* Curated premium shelf. These are ordinary public-domain
     texts, presented as a members' collection. Every signed-in member can read
     any of them, free. A paid tier may be added in a future build. */
  const premiumBooks = [
    {
      key: "premium-meditations",
      id: 2680,
      source: "gutendex",
      premium: true,
      title: "Meditations",
      category: "Philosophy",
      subjects: ["Stoicism", "Ethics"],
      languages: ["en"],
      summary: "The private notebook of a Roman emperor: practical reflections on duty, mortality and keeping a calm mind.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/2680",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/2680/pg2680.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-art-of-war",
      id: 132,
      source: "gutendex",
      premium: true,
      title: "The Art of War",
      category: "Strategy",
      subjects: ["Military art and science", "Strategy"],
      languages: ["en"],
      summary: "The classic treatise on strategy, preparation and winning without unnecessary conflict.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/132",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/132/pg132.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-walden",
      id: 205,
      source: "gutendex",
      premium: true,
      title: "Walden",
      category: "Nature",
      subjects: ["Solitude", "Nature", "Simplicity"],
      languages: ["en"],
      summary: "Two years beside a Massachusetts pond, and a quiet argument for living deliberately.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/205",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/205/pg205.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-dorian-gray",
      id: 174,
      source: "gutendex",
      premium: true,
      title: "The Picture of Dorian Gray",
      category: "Gothic",
      subjects: ["Portraits", "Conduct of life"],
      languages: ["en"],
      summary: "A beautiful portrait ages while its subject does not, in this sharp study of vanity and consequence.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/174",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/174/pg174.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-dracula",
      id: 345,
      source: "gutendex",
      premium: true,
      title: "Dracula",
      category: "Gothic",
      subjects: ["Vampires", "Transylvania (Romania)"],
      languages: ["en"],
      summary: "Letters, diaries and newspaper clippings assemble the hunt for a predator who has come to England.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/345",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/345/pg345.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-the-prophet",
      id: 58585,
      source: "gutendex",
      premium: true,
      title: "The Prophet",
      category: "Poetry",
      subjects: ["Prose poems", "Wisdom"],
      languages: ["en"],
      summary: "Twenty-six poetic essays on love, work, freedom and grief, spoken by a prophet before he departs.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/58585",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/58585/pg58585.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-zarathustra",
      id: 1998,
      source: "gutendex",
      premium: true,
      title: "Thus Spoke Zarathustra",
      category: "Philosophy",
      subjects: ["Superman", "Philosophy"],
      languages: ["en"],
      summary: "A prophet descends from the mountains with a challenging, lyrical call to create one's own values.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/1998",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/1998/pg1998.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-great-gatsby",
      id: 64317,
      source: "gutendex",
      premium: true,
      title: "The Great Gatsby",
      category: "Classics",
      subjects: ["American dream", "Long Island (N.Y.)"],
      languages: ["en"],
      summary: "A mysterious millionaire throws lavish parties in pursuit of a past he cannot repeat.",
      coverUrl: "",
      sourceUrl: "https://www.gutenberg.org/ebooks/64317",
      downloadCount: 0,
      copyright: false,
      reader: {
        engine: "text",
        sourceUrl: "https://www.gutenberg.org/cache/epub/64317/pg64317.txt",
        mimeType: "text/plain; charset=utf-8"
      }
    },
    {
      key: "premium-reader-subconscious",
      id: "premium-reader-subconscious",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Power of Your Subconscious Mind",
      category: "Mindset",
      subjects: ["Subconscious mind", "Self-realization"],
      languages: ["en"],
      summary: "A practical exploration of how subconscious beliefs shape health, relationships and achievement.",
      coverUrl: "assets/premium/covers/premium-reader-subconscious.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Power+of+Your+Subconscious+Mind",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-power-of-your-subconscious-mind.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-4-hour-workweek",
      id: "premium-reader-4-hour-workweek",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The 4-Hour Workweek",
      category: "Productivity",
      subjects: ["Time management", "Lifestyle design"],
      languages: ["en"],
      summary: "A productivity playbook about escaping the office, automating work and designing a deliberate lifestyle.",
      coverUrl: "assets/premium/covers/premium-reader-4-hour-workweek.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+4-Hour+Workweek",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-4-hour-workweek.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-almanack-naval",
      id: "premium-reader-almanack-naval",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Almanack of Wealth and Happiness",
      category: "Wealth & happiness",
      subjects: ["Wealth", "Happiness", "Decision making"],
      languages: ["en"],
      summary: "A curated collection of practical ideas on building wealth, judgement and a calmer life.",
      coverUrl: "assets/premium/covers/premium-reader-almanack-naval.svg",
      sourceUrl: "",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-almanack-of-naval-ravikant.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-wealth-emerson",
      id: "premium-reader-wealth-emerson",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Wealth",
      category: "Essays",
      subjects: ["Conduct of life", "Wealth", "Self-reliance"],
      languages: ["en"],
      summary: "An 1860 essay on work, money and the conduct of life, taken from The Conduct of Life.",
      coverUrl: "assets/premium/covers/premium-reader-wealth-emerson.svg",
      sourceUrl: "https://openlibrary.org/search?q=Wealth",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/wealth-emerson.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-game-of-life",
      id: "premium-reader-game-of-life",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Game of Life and How to Play It",
      category: "Mindset",
      subjects: ["New Thought", "Success", "Self-help"],
      languages: ["en"],
      summary: "A 1925 classic about thought, faith and the everyday practice of shaping a fulfilling life.",
      coverUrl: "assets/premium/covers/premium-reader-game-of-life.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Game+of+Life+and+How+to+Play+It",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-game-of-life-and-how-to-play-it.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-think-and-grow-rich",
      id: "premium-reader-think-and-grow-rich",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Think and Grow Rich",
      category: "Success",
      subjects: ["Success", "Wealth", "Personal development"],
      languages: ["en"],
      summary: "A classic success manual built around desire, persistence and a definite plan.",
      coverUrl: "assets/premium/covers/premium-reader-think-and-grow-rich.svg",
      sourceUrl: "https://openlibrary.org/search?q=Think+and+Grow+Rich",
      downloadCount: 0,
      copyright: false,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/think-and-grow-rich.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-atomic-habits",
      id: "premium-reader-atomic-habits",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Atomic Habits",
      category: "Habits",
      subjects: ["Habit formation", "Behaviour change", "Productivity"],
      languages: ["en"],
      summary: "A practical framework for building small habits that compound into meaningful change.",
      coverUrl: "assets/premium/covers/premium-reader-atomic-habits.svg",
      sourceUrl: "https://openlibrary.org/search?q=Atomic+Habits",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/atomic-habits.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-richest-man-babylon",
      id: "premium-reader-richest-man-babylon",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Richest Man in Babylon",
      category: "Personal finance",
      subjects: ["Finance, Personal", "Saving and investment", "Parables"],
      languages: ["en"],
      summary: "Ancient-Babylonian parables about paying yourself first, living below your means and making money work for you.",
      coverUrl: "assets/premium/covers/premium-reader-richest-man-babylon.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Richest+Man+in+Babylon",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-richest-man-in-babylon.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-science-getting-rich",
      id: "premium-reader-science-getting-rich",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Science of Getting Rich",
      category: "Success",
      subjects: ["Success", "Wealth", "New Thought"],
      languages: ["en"],
      summary: "A 1910 treatise on creative thought, gratitude and purposeful action as the basis of prosperity.",
      coverUrl: "assets/premium/covers/premium-reader-science-getting-rich.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Science+of+Getting+Rich",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-science-of-getting-rich.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-art-of-money-getting",
      id: "premium-reader-art-of-money-getting",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Art of Money Getting",
      category: "Personal finance",
      subjects: ["Money", "Success", "Conduct of life"],
      languages: ["en"],
      summary: "The showman's 1880 lecture on golden rules for earning, keeping and spending money wisely.",
      coverUrl: "assets/premium/covers/premium-reader-art-of-money-getting.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Art+of+Money+Getting",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-art-of-money-getting.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-as-a-man-thinketh",
      id: "premium-reader-as-a-man-thinketh",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "As a Man Thinketh",
      category: "Mindset",
      subjects: ["Thought and thinking", "Self-culture", "Character"],
      languages: ["en"],
      summary: "A short 1902 essay on how thought shapes character, circumstance and achievement.",
      coverUrl: "assets/premium/covers/premium-reader-as-a-man-thinketh.svg",
      sourceUrl: "https://openlibrary.org/search?q=As+a+Man+Thinketh",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/as-a-man-thinketh.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-acres-of-diamonds",
      id: "premium-reader-acres-of-diamonds",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Acres of Diamonds",
      category: "Success",
      subjects: ["Success", "Opportunity", "Self-help"],
      languages: ["en"],
      summary: "A celebrated lecture on finding opportunity close to home instead of searching elsewhere.",
      coverUrl: "assets/premium/covers/premium-reader-acres-of-diamonds.svg",
      sourceUrl: "https://openlibrary.org/search?q=Acres+of+Diamonds",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain · user-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/acres-of-diamonds.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-psychology-of-selling",
      id: "premium-reader-psychology-of-selling",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Psychology of Selling",
      category: "Sales",
      subjects: ["Selling", "Persuasion", "Communication"],
      languages: ["en"],
      summary: "A field guide to selling: building trust, handling objections and closing with confidence.",
      coverUrl: "assets/premium/covers/premium-reader-psychology-of-selling.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Psychology+of+Selling",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-psychology-of-selling.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-no-excuses",
      id: "premium-reader-no-excuses",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "No Excuses!",
      subtitle: "The Power of Self-Discipline",
      category: "Discipline",
      subjects: ["Self-discipline", "Habits", "Goal setting"],
      languages: ["en"],
      summary: "A twenty-one chapter program for building the discipline that turns intentions into finished work.",
      coverUrl: "assets/premium/covers/premium-reader-no-excuses.svg",
      sourceUrl: "https://openlibrary.org/search?q=No+Excuses%21",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/no-excuses-the-power-of-self-discipline.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-million-dollar-habits",
      id: "premium-reader-million-dollar-habits",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Million Dollar Habits",
      category: "Success habits",
      subjects: ["Habits", "Success", "Personal development"],
      languages: ["en"],
      summary: "How everyday habits decide income, health and relationships, and how to replace the ones holding you back.",
      coverUrl: "assets/premium/covers/premium-reader-million-dollar-habits.svg",
      sourceUrl: "https://openlibrary.org/search?q=Million+Dollar+Habits",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/million-dollar-habits.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-william-james-metaphysics",
      id: "premium-reader-william-james-metaphysics",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Radical Empiricism and the Metaphysics of Experience",
      category: "Philosophy",
      subjects: ["Pragmatism", "Metaphysics", "Empiricism"],
      languages: ["en"],
      summary: "A close reading of radical empiricism, showing how experience rather than substance becomes the ground of metaphysics.",
      coverUrl: "assets/premium/covers/premium-reader-william-james-metaphysics.svg",
      sourceUrl: "",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 263,
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/william-james-metaphysics-of-experience.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-pragmatism-way-of-life",
      id: "premium-reader-pragmatism-way-of-life",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Pragmatism as a Way of Life",
      subtitle: "The Lasting Legacy of Pragmatism",
      category: "Philosophy",
      subjects: ["Pragmatism", "Truth", "Democracy"],
      languages: ["en"],
      summary: "Essays arguing that pragmatism still offers a live account of truth, inquiry and democratic life.",
      coverUrl: "assets/premium/covers/premium-reader-pragmatism-way-of-life.svg",
      sourceUrl: "https://openlibrary.org/search?q=Pragmatism+as+a+Way+of+Life",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 475,
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/pragmatism-as-a-way-of-life.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-exploring-unseen-worlds",
      id: "premium-reader-exploring-unseen-worlds",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Exploring Unseen Worlds",
      subtitle: "The Philosophy of Mysticism",
      category: "Philosophy of religion",
      subjects: ["Mysticism", "Religious experience", "Philosophy of religion"],
      languages: ["en"],
      summary: "A study of the varieties of religious experience and what mystical experience can still say to a sceptical, scientific age.",
      coverUrl: "assets/premium/covers/premium-reader-exploring-unseen-worlds.svg",
      sourceUrl: "https://openlibrary.org/search?q=Exploring+Unseen+Worlds",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 466,
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/exploring-unseen-worlds.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-get-out-of-your-mind",
      id: "premium-reader-get-out-of-your-mind",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Get Out of Your Mind and Into Your Life",
      subtitle: "The New Acceptance and Commitment Therapy",
      category: "Acceptance & commitment",
      subjects: ["Acceptance and commitment therapy", "Anxiety", "Self-help"],
      languages: ["en"],
      summary: "A workbook that teaches defusion and values-based action, so painful thoughts stop running the day.",
      coverUrl: "assets/premium/covers/premium-reader-get-out-of-your-mind.svg",
      sourceUrl: "https://openlibrary.org/search?q=Get+Out+of+Your+Mind+and+Into+Your+Life",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 215,
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/get-out-of-your-mind-and-into-your-life.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-overcoming-impulse-control",
      id: "premium-reader-overcoming-impulse-control",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Overcoming Impulse Control Problems",
      subtitle: "A Cognitive-Behavioral Therapy Approach",
      category: "Psychology",
      subjects: ["Impulse control disorders", "Cognitive therapy", "Self-help"],
      languages: ["en"],
      summary: "A structured CBT workbook for skin picking, hair pulling, compulsive buying and other repetitive behaviours that feel uncontrollable.",
      coverUrl: "assets/premium/covers/premium-reader-overcoming-impulse-control.svg",
      sourceUrl: "https://openlibrary.org/search?q=Overcoming+Impulse+Control+Problems",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 123,
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/overcoming-impulse-control-problems.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-routledge-embodied-cognition",
      id: "premium-reader-routledge-embodied-cognition",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Routledge Handbook of Embodied Cognition",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Philosophy of mind", "Cognitive science"],
      languages: ["en"],
      language: "en",
      summary: "A wide-ranging scholarly guide to embodied cognition: perception, action, emotion, language and the situated mind.",
      coverUrl: "assets/premium/covers/premium-reader-routledge-embodied-cognition.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Routledge+Handbook+of+Embodied+Cognition",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 416,
      readingTracks: ["growth-ideas"],
      readingTime: "About 11 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-routledge-handbook-of-embodied-cognition.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-embodied-mind",
      id: "premium-reader-embodied-mind",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Embodied Mind",
      subtitle: "Cognitive Science and Human Experience",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Phenomenology", "Cognitive science"],
      languages: ["en"],
      language: "en",
      summary: "The landmark study that brought phenomenology and cognitive science together to argue that mind is enacted, embodied and embedded.",
      coverUrl: "assets/premium/covers/premium-reader-embodied-mind.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Embodied+Mind",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 368,
      readingTracks: ["growth-ideas"],
      readingTime: "About 10 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-embodied-mind.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-radical-embodied-cognitive-science",
      id: "premium-reader-radical-embodied-cognitive-science",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Radical Embodied Cognitive Science",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Dynamical systems", "Cognitive science"],
      languages: ["en"],
      language: "en",
      summary: "A case for a radically embodied cognitive science, grounded in dynamical systems and the animal-environment relation.",
      coverUrl: "assets/premium/covers/premium-reader-radical-embodied-cognitive-science.svg",
      sourceUrl: "https://openlibrary.org/search?q=Radical+Embodied+Cognitive+Science",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 257,
      readingTracks: ["growth-ideas"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/radical-embodied-cognitive-science.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-craving-mind",
      id: "reader-the-craving-mind",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Craving Mind",
      subtitle: "From Cigarettes to Smartphones to Love",
      category: "Mindfulness & habits",
      subjects: ["Habit breaking", "Mindfulness", "Craving"],
      languages: ["en"],
      language: "en",
      summary: "A psychiatrist explains the loop of trigger, behaviour and reward, and how curious, kind attention loosens the grip of craving.",
      coverUrl: "assets/library/covers/reader-the-craving-mind.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Craving+Mind",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 265,
      readingTracks: ["growth-ideas"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-craving-mind.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-sport-embodied-cognition",
      id: "premium-reader-sport-embodied-cognition",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Handbook of Embodied Cognition and Sport Psychology",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Sport psychology", "Motor learning"],
      languages: ["en"],
      language: "en",
      summary: "A multidisciplinary handbook on how embodied cognition reshapes sport psychology: skill, expertise, flow, injury and the moving mind.",
      coverUrl: "assets/premium/covers/premium-reader-sport-embodied-cognition.svg",
      sourceUrl: "https://openlibrary.org/search?q=Handbook+of+Embodied+Cognition+and+Sport+Psychology",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 782,
      readingTracks: ["growth-ideas"],
      readingTime: "About 20 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/handbook-of-embodied-cognition-and-sport-psychology.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-embodied-cognition-shapiro",
      id: "premium-reader-embodied-cognition-shapiro",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Embodied Cognition",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Philosophy of mind", "Cognitive science"],
      languages: ["en"],
      language: "en",
      summary: "A concise introduction to embodied cognition, weighing the evidence for and against the idea that thinking is shaped by the body.",
      coverUrl: "assets/premium/covers/premium-reader-embodied-cognition-shapiro.svg",
      sourceUrl: "https://openlibrary.org/search?q=Embodied+Cognition",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 246,
      readingTracks: ["growth-ideas"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/embodied-cognition-lawrence-shapiro.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-embodiment-political-economy",
      id: "premium-reader-embodiment-political-economy",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "Embodiment, Political Economy and Human Flourishing",
      subtitle: "An Embodied Cognition Approach to Economic Life",
      category: "Embodied cognition",
      subjects: ["Embodied cognition", "Political economy", "Human flourishing"],
      languages: ["en"],
      language: "en",
      summary: "An embodied-cognition account of economic life, arguing that markets, institutions and wellbeing are grounded in bodily experience and social practice.",
      coverUrl: "assets/premium/covers/premium-reader-embodiment-political-economy.svg",
      sourceUrl: "https://openlibrary.org/search?q=Embodiment%2C+Political+Economy+and+Human+Flourishing",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 605,
      readingTracks: ["growth-ideas"],
      readingTime: "About 16 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/embodiment-political-economy-and-human-flourishing.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-how-to-live-on-24-hours",
      id: "premium-reader-how-to-live-on-24-hours",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "How to Live on 24 Hours a Day",
      category: "Time & focus",
      subjects: ["Time management", "Self-culture", "Conduct of life"],
      languages: ["en"],
      language: "en",
      summary: "A brisk, practical guide to turning the hours outside work into a richer life of reading, reflection and deliberate self-culture.",
      pages: 20,
      readingTracks: ["growth-ideas", "quick-reads"],
      coverUrl: "assets/premium/covers/premium-reader-how-to-live-on-24-hours.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2274",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 45 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/how-to-live-on-24-hours.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-kybalion",
      id: "premium-reader-kybalion",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Kybalion",
      category: "Hermetic philosophy",
      subjects: ["Hermeticism", "Mind and reality", "Axioms"],
      languages: ["en"],
      language: "en",
      summary: "A compact study of seven Hermetic principles, from mentalism and correspondence to rhythm and gender, presented as a key to ancient wisdom.",
      pages: 50,
      readingTracks: ["growth-ideas"],
      coverUrl: "assets/premium/covers/premium-reader-kybalion.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/14209",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1.5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/the-kybalion.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "premium-reader-power-of-concentration",
      id: "premium-reader-power-of-concentration",
      source: "bundled",
      premium: true,
      collection: "Reader editions",
      title: "The Power of Concentration",
      category: "Focus & discipline",
      subjects: ["Attention", "Will", "Self-control"],
      languages: ["en"],
      language: "en",
      summary: "A course of short lessons on strengthening attention, steadying the will and turning concentration into a practical daily habit.",
      pages: 57,
      readingTracks: ["growth-ideas"],
      coverUrl: "assets/premium/covers/premium-reader-power-of-concentration.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/1570",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/premium/power-of-concentration.pdf",
        mimeType: "application/pdf"
      }
    }
  ];

  /* Free reader editions supplied by the project owner. Unlike the paid PDF
     shelf above, these open for every signed-in reader: the English volume is
     merged into the main catalog and the Hindi volume into the Hindi shelf. */
  const readerEditions = [
    {
      key: "reader-discovery-of-india",
      id: "reader-discovery-of-india",
      source: "bundled",
      collection: "Reader editions",
      title: "The Discovery of India",
      category: "Indian history",
      subjects: ["India -- History", "Civilization", "Nationalism"],
      languages: ["en"],
      language: "en",
      summary: "A 1946 survey of India's past, from the Indus valley and the Vedas to the freedom movement, written during a period of imprisonment at Ahmednagar.",
      pages: 580,
      readingTracks: ["history-ideas"],
      coverUrl: "assets/library/covers/reader-discovery-of-india.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Discovery+of+India",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-discovery-of-india.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-bharat-ki-khoj",
      id: "reader-bharat-ki-khoj",
      source: "bundled",
      collection: "Reader editions",
      title: "भारत की खोज",
      subtitle: "संक्षिप्त संस्करण",
      category: "भारतीय इतिहास",
      categoryEn: "Indian history",
      subjects: ["भारत -- इतिहास", "सभ्यता", "राष्ट्रवाद"],
      languages: ["hi"],
      language: "hi",
      hindi: true,
      summary: "भारत के इतिहास, संस्कृति और स्वतंत्रता संग्राम की कहानी का हिंदी संक्षिप्त संस्करण।",
      pages: 97,
      readingTracks: ["hindi-sahitya"],
      coverUrl: "assets/library/covers/reader-bharat-ki-khoj.svg",
      sourceUrl: "https://openlibrary.org/search?q=%E0%A4%AD%E0%A4%BE%E0%A4%B0%E0%A4%A4+%E0%A4%95%E0%A5%80+%E0%A4%96%E0%A5%8B%E0%A4%9C",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/bharat-ki-khoj.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-time-machine",
      id: "reader-time-machine",
      source: "bundled",
      collection: "Reader editions",
      title: "The Time Machine",
      category: "Classic science fiction",
      subjects: ["Time travel", "Science fiction", "Victorian England"],
      languages: ["en"],
      language: "en",
      summary: "A Victorian inventor travels far into the future and watches the human story unwind into something strange and beautiful.",
      coverUrl: "assets/library/covers/reader-time-machine.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/35",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 66,
      readingTracks: ["quick-reads", "classic-fiction"],
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-time-machine.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-hound-of-the-baskervilles",
      id: "reader-hound-of-the-baskervilles",
      source: "bundled",
      collection: "Reader editions",
      title: "The Hound of the Baskervilles",
      category: "Detective fiction",
      subjects: ["Sherlock Holmes", "Dartmoor", "Mystery"],
      languages: ["en"],
      language: "en",
      summary: "Holmes and Watson travel to Dartmoor to untangle a family curse, a phantom hound and one very human murderer.",
      coverUrl: "assets/library/covers/reader-hound-of-the-baskervilles.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2852",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 73,
      readingTracks: ["quick-reads", "classic-fiction", "detective-mystery"],
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-hound-of-the-baskervilles.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-journey-to-the-centre-of-the-earth",
      id: "reader-journey-to-the-centre-of-the-earth",
      source: "bundled",
      collection: "Reader editions",
      title: "Journey to the Centre of the Earth",
      category: "Science adventure",
      subjects: ["Underground worlds", "Dinosaurs", "Expeditions"],
      languages: ["en"],
      language: "en",
      summary: "A professor finds a cryptic manuscript that sends his party down a volcano and into a living world beneath the surface.",
      coverUrl: "assets/library/covers/reader-journey-to-the-centre-of-the-earth.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/18857",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 155,
      readingTracks: ["classic-fiction"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/journey-to-the-centre-of-the-earth.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-war-of-the-worlds",
      id: "reader-war-of-the-worlds",
      source: "bundled",
      collection: "Reader editions",
      title: "The War of the Worlds",
      category: "Classic science fiction",
      subjects: ["Alien invasion", "Mars", "Science fiction"],
      languages: ["en"],
      language: "en",
      summary: "Cylinders fall across England and the Martians rise from them, turning the ordinary suburbs of London into a battlefield.",
      coverUrl: "assets/library/covers/reader-war-of-the-worlds.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/36",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 293,
      readingTracks: ["classic-fiction"],
      readingTime: "About 8 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-war-of-the-worlds.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-art-of-war",
      id: "reader-art-of-war",
      source: "bundled",
      collection: "Reader editions",
      title: "The Art of War",
      category: "Strategy & leadership",
      subjects: ["Strategy", "Leadership", "Military science"],
      languages: ["en"],
      language: "en",
      summary: "The short classic on strategy, preparation and knowing the ground, in a public-domain translation.",
      coverUrl: "assets/library/covers/reader-art-of-war.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/132",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 104,
      readingTracks: ["quick-reads", "growth-ideas"],
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-art-of-war.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-meditations",
      id: "reader-meditations",
      source: "bundled",
      collection: "Reader editions",
      title: "Meditations",
      category: "Stoic philosophy",
      subjects: ["Stoicism", "Ethics", "Self-discipline"],
      languages: ["en"],
      language: "en",
      summary: "The private notebooks of a Roman emperor: short, direct reminders on focus, duty, patience and the life of the mind.",
      coverUrl: "assets/library/covers/reader-meditations.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2680",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 128,
      readingTracks: ["quick-reads", "growth-ideas"],
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/meditations.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-letters-from-a-stoic",
      id: "reader-letters-from-a-stoic",
      source: "bundled",
      collection: "Reader editions",
      title: "Letters from a Stoic",
      category: "Stoic philosophy",
      subjects: ["Stoicism", "Friendship", "Daily practice"],
      languages: ["en"],
      language: "en",
      summary: "Letters to a younger friend about time, ambition, grief and how to keep a steady mind in an unsteady world.",
      coverUrl: "assets/library/covers/reader-letters-from-a-stoic.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/56075",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 575,
      readingTracks: ["growth-ideas"],
      readingTime: "A long read",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/letters-from-a-stoic.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-crime-and-punishment",
      id: "reader-crime-and-punishment",
      source: "bundled",
      collection: "Reader editions",
      title: "Crime and Punishment",
      translator: "Oliver Ready",
      category: "Psychological fiction",
      subjects: ["Guilt", "Redemption", "Saint Petersburg (Russia)"],
      languages: ["en"],
      language: "en",
      summary: "A destitute student commits a murder to prove a theory, then discovers that conscience is a punishment no argument can outrun.",
      coverUrl: "assets/library/covers/reader-crime-and-punishment.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2554",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 741,
      readingTracks: ["classic-fiction", "history-ideas"],
      readingTime: "A long read",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/crime-and-punishment.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-80-20-principle",
      id: "reader-the-80-20-principle",
      source: "bundled",
      collection: "Reader editions",
      title: "The 80/20 Principle",
      subtitle: "The Secret to Achieving More with Less",
      category: "Productivity",
      subjects: ["Time management", "Productivity", "Decision making"],
      languages: ["en"],
      language: "en",
      summary: "The argument that a small fraction of effort produces most results, and how to find that fraction in study, work and money.",
      coverUrl: "assets/library/covers/reader-the-80-20-principle.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+80%2F20+Principle",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 290,
      readingTracks: ["growth-ideas"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-80-20-principle.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-adventures-of-sherlock-holmes",
      id: "reader-adventures-of-sherlock-holmes",
      source: "bundled",
      collection: "Reader editions",
      title: "The Adventures of Sherlock Holmes",
      category: "Detective fiction",
      subjects: ["Sherlock Holmes", "Short stories", "London"],
      languages: ["en"],
      language: "en",
      summary: "Twelve cases that made Baker Street famous, from a royal scandal to the Red-Headed League and the speckled band.",
      coverUrl: "assets/library/covers/reader-adventures-of-sherlock-holmes.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/1661",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 261,
      readingTracks: ["detective-mystery"],
      readingTime: "About 8 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-adventures-of-sherlock-holmes.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-mysterious-affair-at-styles",
      id: "reader-mysterious-affair-at-styles",
      source: "bundled",
      collection: "Reader editions",
      title: "The Mysterious Affair at Styles",
      category: "Detective fiction",
      subjects: ["Hercule Poirot", "Country houses", "Poisoning"],
      languages: ["en"],
      language: "en",
      summary: "Poirot's first case: a wealthy widow dies in a locked country house and everyone in the household has a reason to lie.",
      coverUrl: "assets/library/covers/reader-mysterious-affair-at-styles.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/863",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 176,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-mysterious-affair-at-styles.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-murder-on-the-links",
      id: "reader-murder-on-the-links",
      source: "bundled",
      collection: "Reader editions",
      title: "The Murder on the Links",
      category: "Detective fiction",
      subjects: ["Hercule Poirot", "Golf", "Kidnapping"],
      languages: ["en"],
      language: "en",
      summary: "A body in a shallow grave on a golf course, a vanished notebook, and a detective who refuses to trust the obvious answer.",
      coverUrl: "assets/library/covers/reader-murder-on-the-links.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Murder+on+the+Links",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 202,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-murder-on-the-links.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-innocence-of-father-brown",
      id: "reader-innocence-of-father-brown",
      source: "bundled",
      collection: "Reader editions",
      title: "The Innocence of Father Brown",
      category: "Detective fiction",
      subjects: ["Father Brown", "Short stories", "Paradox"],
      languages: ["en"],
      language: "en",
      summary: "A mild-mannered priest solves impossible crimes by understanding the sinner rather than the clues.",
      coverUrl: "assets/library/covers/reader-innocence-of-father-brown.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/204",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 124,
      readingTracks: ["detective-mystery"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-innocence-of-father-brown.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-maltese-falcon",
      id: "reader-the-maltese-falcon",
      source: "bundled",
      collection: "Reader editions",
      title: "The Maltese Falcon",
      category: "Hard-boiled detective",
      subjects: ["Sam Spade", "San Francisco", "Femme fatale"],
      languages: ["en"],
      language: "en",
      summary: "Sam Spade chases a jewelled falcon through a fog of lies, double-crosses and one very memorable femme fatale.",
      coverUrl: "assets/library/covers/reader-the-maltese-falcon.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Maltese+Falcon",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 127,
      readingTracks: ["detective-mystery"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-maltese-falcon.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-thirty-nine-steps",
      id: "reader-the-thirty-nine-steps",
      source: "bundled",
      collection: "Reader editions",
      title: "The Thirty-Nine Steps",
      category: "Spy fiction",
      subjects: ["Richard Hannay", "Espionage", "Manhunt"],
      languages: ["en"],
      language: "en",
      summary: "A man on the run from a spy ring has days to stop a political assassination, using disguise and nerve.",
      coverUrl: "assets/library/covers/reader-the-thirty-nine-steps.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/558",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 184,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-thirty-nine-steps.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-greenmantle",
      id: "reader-greenmantle",
      source: "bundled",
      collection: "Reader editions",
      title: "Greenmantle",
      category: "Spy fiction",
      subjects: ["Richard Hannay", "World War I", "Espionage"],
      languages: ["en"],
      language: "en",
      summary: "Richard Hannay is sent into wartime Europe to find a hidden prophet behind a German plot.",
      coverUrl: "assets/library/covers/reader-greenmantle.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/559",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 232,
      readingTracks: ["detective-mystery"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/greenmantle.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-secret-agent",
      id: "reader-the-secret-agent",
      source: "bundled",
      collection: "Reader editions",
      title: "The Secret Agent",
      subtitle: "A Simple Tale",
      category: "Spy fiction",
      subjects: ["Anarchism", "London", "Terrorism"],
      languages: ["en"],
      language: "en",
      summary: "A London shopkeeper doubling as an anarchist agent is pushed into a bombing that destroys his family.",
      coverUrl: "assets/library/covers/reader-the-secret-agent.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/974",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 145,
      readingTracks: ["detective-mystery"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-secret-agent.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-riddle-of-the-sands",
      id: "reader-the-riddle-of-the-sands",
      source: "bundled",
      collection: "Reader editions",
      title: "The Riddle of the Sands",
      category: "Spy fiction",
      subjects: ["Sailing", "Frisian Islands", "Invasion"],
      languages: ["en"],
      language: "en",
      summary: "Two yachtsmen exploring the Frisian sands stumble on a secret invasion plan.",
      coverUrl: "assets/library/covers/reader-the-riddle-of-the-sands.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2360",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 181,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-riddle-of-the-sands.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-ashenden",
      id: "reader-ashenden",
      source: "bundled",
      collection: "Reader editions",
      title: "Ashenden",
      subtitle: "Or the British Agent",
      category: "Spy fiction",
      subjects: ["Espionage", "World War I", "Short stories"],
      languages: ["en"],
      language: "en",
      summary: "A fictionalised intelligence officer learns that spycraft is mostly waiting, lying and paperwork.",
      coverUrl: "assets/library/covers/reader-ashenden.svg",
      sourceUrl: "https://openlibrary.org/search?q=Ashenden",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 157,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/ashenden.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-moonstone",
      id: "reader-the-moonstone",
      source: "bundled",
      collection: "Reader editions",
      title: "The Moonstone",
      category: "Mystery fiction",
      subjects: ["Diamonds", "India", "Victorian England"],
      languages: ["en"],
      language: "en",
      summary: "A cursed Indian diamond disappears from an English country house, told by a chain of unreliable witnesses.",
      coverUrl: "assets/library/covers/reader-the-moonstone.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/155",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 527,
      readingTracks: ["detective-mystery"],
      readingTime: "A long read",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-moonstone.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-murders-in-the-rue-morgue",
      id: "reader-murders-in-the-rue-morgue",
      source: "bundled",
      collection: "Reader editions",
      title: "The Murders in the Rue Morgue",
      category: "Mystery fiction",
      subjects: ["C. Auguste Dupin", "Locked room", "Paris"],
      languages: ["en"],
      language: "en",
      summary: "A locked-room murder in Paris introduces the detective who solves by pure reasoning: C. Auguste Dupin.",
      coverUrl: "assets/library/covers/reader-murders-in-the-rue-morgue.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2148",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 30,
      readingTracks: ["detective-mystery"],
      readingTime: "About 1 hour",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-murders-in-the-rue-morgue.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-mystery-of-the-yellow-room",
      id: "reader-mystery-of-the-yellow-room",
      source: "bundled",
      collection: "Reader editions",
      title: "The Mystery of the Yellow Room",
      category: "Mystery fiction",
      subjects: ["Locked room", "Journalism", "France"],
      languages: ["en"],
      language: "en",
      summary: "A young reporter investigates a locked-room attack that no one could have committed.",
      coverUrl: "assets/library/covers/reader-mystery-of-the-yellow-room.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/1685",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 226,
      readingTracks: ["detective-mystery"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-mystery-of-the-yellow-room.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-whose-body",
      id: "reader-whose-body",
      source: "bundled",
      collection: "Reader editions",
      title: "Whose Body?",
      category: "Detective fiction",
      subjects: ["Lord Peter Wimsey", "London", "Disappearance"],
      languages: ["en"],
      language: "en",
      summary: "Lord Peter Wimsey finds a body in a bath, and the trail leads through London finance and a missing architect.",
      coverUrl: "assets/library/covers/reader-whose-body.svg",
      sourceUrl: "https://openlibrary.org/search?q=Whose+Body%3F",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 180,
      readingTracks: ["detective-mystery"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/whose-body.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-sign-of-the-four",
      id: "reader-the-sign-of-the-four",
      source: "bundled",
      collection: "Reader editions",
      title: "The Sign of the Four",
      category: "Detective fiction",
      subjects: ["Sherlock Holmes", "Treasure", "Colonial India"],
      languages: ["en"],
      language: "en",
      summary: "A stolen treasure, a one-legged man and a pact made in India bring Holmes his most personal case.",
      coverUrl: "assets/library/covers/reader-the-sign-of-the-four.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2097",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 51,
      readingTracks: ["detective-mystery"],
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-sign-of-the-four.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-spirit-of-noir",
      id: "reader-the-spirit-of-noir",
      source: "bundled",
      collection: "Comics",
      title: "The Spirit of Noir",
      subtitle: "Shadows, Angles and Moral Fog",
      category: "Comics criticism",
      subjects: ["The Spirit", "Film noir", "Comics criticism"],
      languages: ["en"],
      language: "en",
      summary: "A study of how a classic masked crime-fighter comic borrowed the shadows, angles and moral fog of film noir.",
      coverUrl: "assets/library/covers/reader-the-spirit-of-noir.svg",
      sourceUrl: "https://filmnoirfoundation.org/",
      downloadCount: 0,
      copyright: true,
      rights: "Comics scholarship · supplied by the library",
      pages: 6,
      readingTracks: ["comics-graphic-novels"],
      readingTime: "About 20 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-spirit-of-noir.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-krazy-kat-and-cummings",
      id: "reader-krazy-kat-and-cummings",
      source: "bundled",
      collection: "Comics",
      title: "Krazy Kat & Modernism",
      subtitle: "Panels, Poetry and Visual Language",
      category: "Comics criticism",
      subjects: ["Krazy Kat", "Comics", "Modernism"],
      languages: ["en"],
      language: "en",
      summary: "A 13-page essay on how a landmark comic strip shaped the visual language of modernist poetry.",
      coverUrl: "assets/library/covers/reader-krazy-kat-and-cummings.svg",
      sourceUrl: "https://en.wikipedia.org/wiki/Krazy_Kat",
      downloadCount: 0,
      copyright: true,
      rights: "Comics scholarship · supplied by the library",
      pages: 12,
      readingTracks: ["comics-graphic-novels"],
      readingTime: "About 40 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/krazy-kat-and-cummings.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-tarzan-of-the-apes",
      id: "reader-tarzan-of-the-apes",
      source: "bundled",
      collection: "Reader editions",
      title: "Tarzan of the Apes",
      category: "Classic adventure novel",
      subjects: ["Africa", "Jungle", "Pulp adventure"],
      languages: ["en"],
      language: "en",
      summary: "The 1914 pulp novel that spawned a century of comics, films and strips — Lord Greystoke raised by apes.",
      coverUrl: "assets/library/covers/reader-tarzan-of-the-apes.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/78",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      pages: 211,
      readingTracks: ["classic-fiction", "comics-graphic-novels"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/tarzan-of-the-apes.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-middle-passage",
      id: "reader-the-middle-passage",
      source: "bundled",
      collection: "Reader editions",
      title: "The Middle Passage",
      subtitle: "From Misery to Meaning in Midlife",
      category: "Midlife & meaning",
      subjects: ["Midlife", "Jungian psychology", "Individuation"],
      languages: ["en"],
      language: "en",
      summary: "A psychological reading of midlife as a passage through loss and disillusionment toward a more honest, self-authored life.",
      coverUrl: "assets/library/covers/reader-the-middle-passage.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Middle+Passage",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 245,
      readingTracks: ["second-half-life"],
      readingTime: "About 6 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-middle-passage-midlife.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-100-simple-secrets-best-half",
      id: "reader-100-simple-secrets-best-half",
      source: "bundled",
      collection: "Reader editions",
      title: "The 100 Simple Secrets of the Best Half of Life",
      category: "Positive aging",
      subjects: ["Aging", "Well-being", "Relationships"],
      languages: ["en"],
      language: "en",
      summary: "A hundred short, research-backed lessons on health, relationships and purpose for the second half of life.",
      coverUrl: "assets/library/covers/reader-100-simple-secrets-best-half.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+100+Simple+Secrets+of+the+Best+Half+of+Life",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 220,
      readingTracks: ["second-half-life"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-100-simple-secrets-of-the-best-half-of-life.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-survival-papers",
      id: "reader-the-survival-papers",
      source: "bundled",
      collection: "Reader editions",
      title: "The Survival Papers",
      subtitle: "Anatomy of a Midlife Crisis",
      category: "Jungian psychology",
      subjects: ["Midlife crisis", "Jungian psychology", "Individuation"],
      languages: ["en"],
      language: "en",
      summary: "A Jungian analyst's field notes on the midlife crisis — the collapse of old identities and the difficult birth of a truer self.",
      coverUrl: "assets/library/covers/reader-the-survival-papers.svg",
      sourceUrl: "https://openlibrary.org/search?q=The+Survival+Papers",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 156,
      readingTracks: ["second-half-life"],
      readingTime: "About 4 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-survival-papers-midlife-crisis.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-living-an-examined-life",
      id: "reader-living-an-examined-life",
      source: "bundled",
      collection: "Reader editions",
      title: "Living an Examined Life",
      subtitle: "Wisdom for the Second Half of the Journey",
      category: "Midlife & meaning",
      subjects: ["Self-knowledge", "Midlife", "Jungian psychology"],
      languages: ["en"],
      language: "en",
      summary: "The questions that matter after the first half: vocation, relationship, mortality and the courage to become yourself.",
      coverUrl: "assets/library/covers/reader-living-an-examined-life.svg",
      sourceUrl: "https://openlibrary.org/search?q=Living+an+Examined+Life",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 122,
      readingTracks: ["second-half-life"],
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/living-an-examined-life.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-finding-meaning-second-half",
      id: "reader-finding-meaning-second-half",
      source: "bundled",
      collection: "Reader editions",
      title: "Finding Meaning in the Second Half of Life",
      category: "Midlife & meaning",
      subjects: ["Midlife", "Meaning", "Jungian psychology"],
      languages: ["en"],
      language: "en",
      summary: "A Jungian guide to the second half of life, where meaning is rebuilt after the ambitions and certainties of youth fall away.",
      coverUrl: "assets/library/covers/reader-finding-meaning-second-half.svg",
      sourceUrl: "https://openlibrary.org/search?q=Finding+Meaning+in+the+Second+Half+of+Life",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 279,
      readingTracks: ["second-half-life"],
      readingTime: "About 7 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/finding-meaning-in-the-second-half-of-life.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-finding-meaning-at-midlife",
      id: "reader-finding-meaning-at-midlife",
      source: "bundled",
      collection: "Reader editions",
      title: "Finding Meaning in Life, at Midlife and Beyond",
      subtitle: "Wisdom and Spirit from Logotherapy",
      category: "Logotherapy",
      subjects: ["Logotherapy", "Midlife", "Meaning"],
      languages: ["en"],
      language: "en",
      summary: "Drawing on logotherapy, this book shows how meaning, purpose and spirit can be renewed at midlife and in later years.",
      coverUrl: "assets/library/covers/reader-finding-meaning-at-midlife.svg",
      sourceUrl: "https://openlibrary.org/search?q=Finding+Meaning+in+Life%2C+at+Midlife+and+Beyond",
      downloadCount: 0,
      copyright: true,
      rights: "User-supplied PDF",
      pages: 189,
      readingTracks: ["second-half-life"],
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/finding-meaning-at-midlife-and-beyond.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-huckleberry-finn",
      id: "reader-huckleberry-finn",
      source: "bundled",
      collection: "Reader editions",
      title: "Adventures of Huckleberry Finn",
      category: "Classic adventure",
      subjects: ["Mississippi River", "Boyhood", "Freedom"],
      languages: ["en"],
      language: "en",
      summary: "A boy and a man escaping down the Mississippi on a raft discover friendship, conscience and the meaning of freedom.",
      pages: 168,
      readingTracks: ["classic-fiction"],
      coverUrl: "assets/library/covers/reader-huckleberry-finn.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/76",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/adventures-of-huckleberry-finn.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-metamorphosis",
      id: "reader-the-metamorphosis",
      source: "bundled",
      collection: "Reader editions",
      title: "The Metamorphosis",
      category: "Modern classic",
      subjects: ["Alienation", "Family", "Transformation"],
      languages: ["en"],
      language: "en",
      summary: "A travelling salesman wakes to find himself transformed into a giant insect, and his family must reckon with what he has become.",
      pages: 29,
      readingTracks: ["quick-reads", "classic-fiction"],
      coverUrl: "assets/library/covers/reader-the-metamorphosis.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/5200",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1 hour",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-metamorphosis.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-call-of-the-wild",
      id: "reader-the-call-of-the-wild",
      source: "bundled",
      collection: "Reader editions",
      title: "The Call of the Wild",
      category: "Classic adventure",
      subjects: ["Dogs", "Klondike", "Survival"],
      languages: ["en"],
      language: "en",
      summary: "A stolen dog is thrown into the harsh Klondike gold rush and gradually answers the call of the wild.",
      pages: 45,
      readingTracks: ["quick-reads", "classic-fiction"],
      coverUrl: "assets/library/covers/reader-the-call-of-the-wild.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/215",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1.5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-call-of-the-wild.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-souls-of-black-folk",
      id: "reader-the-souls-of-black-folk",
      source: "bundled",
      collection: "Reader editions",
      title: "The Souls of Black Folk",
      category: "History & essays",
      subjects: ["African American history", "Reconstruction", "Music"],
      languages: ["en"],
      language: "en",
      summary: "A landmark collection of essays and sketches on race, education, music and life in the American South after emancipation.",
      pages: 102,
      readingTracks: ["history-ideas", "quick-reads"],
      coverUrl: "assets/library/covers/reader-the-souls-of-black-folk.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/408",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-souls-of-black-folk.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-tao-te-ching",
      id: "reader-tao-te-ching",
      source: "bundled",
      collection: "Reader editions",
      title: "Tao Te Ching",
      category: "Eastern philosophy",
      subjects: ["Taoism", "Wisdom", "Poetry"],
      languages: ["en"],
      language: "en",
      summary: "Eighty-one compact chapters of aphorisms and verse on simplicity, stillness and the way of the sage.",
      pages: 21,
      readingTracks: ["growth-ideas", "quick-reads"],
      coverUrl: "assets/library/covers/reader-tao-te-ching.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/216",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 45 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/tao-te-ching.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-yellow-wallpaper",
      id: "reader-the-yellow-wallpaper",
      source: "bundled",
      collection: "Reader editions",
      title: "The Yellow Wallpaper",
      category: "Gothic fiction",
      subjects: ["Mental health", "Marriage", "Isolation"],
      languages: ["en"],
      language: "en",
      summary: "A woman confined to a rented room for her health becomes fixated on the wallpaper covering its walls.",
      pages: 13,
      readingTracks: ["quick-reads", "classic-fiction"],
      coverUrl: "assets/library/covers/reader-the-yellow-wallpaper.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/1952",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 30 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-yellow-wallpaper.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-jekyll-and-hyde",
      id: "reader-jekyll-and-hyde",
      source: "bundled",
      collection: "Reader editions",
      title: "The Strange Case of Dr. Jekyll and Mr. Hyde",
      category: "Gothic mystery",
      subjects: ["Duality", "London", "Secrecy"],
      languages: ["en"],
      language: "en",
      summary: "A respectable London doctor's experiments with a potion reveal a second, darker self.",
      pages: 38,
      readingTracks: ["quick-reads", "classic-fiction", "detective-mystery"],
      coverUrl: "assets/library/covers/reader-jekyll-and-hyde.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/43",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1.5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-strange-case-of-dr-jekyll-and-mr-hyde.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-scarlet-letter",
      id: "reader-the-scarlet-letter",
      source: "bundled",
      collection: "Reader editions",
      title: "The Scarlet Letter",
      category: "Classic fiction",
      subjects: ["Puritan New England", "Guilt", "Community"],
      languages: ["en"],
      language: "en",
      summary: "In a Puritan settlement, a woman condemned to wear a mark of shame must live with the secret of her child's father.",
      pages: 103,
      readingTracks: ["classic-fiction", "quick-reads"],
      coverUrl: "assets/library/covers/reader-the-scarlet-letter.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/33",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-scarlet-letter.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-turn-of-the-screw",
      id: "reader-the-turn-of-the-screw",
      source: "bundled",
      collection: "Reader editions",
      title: "The Turn of the Screw",
      category: "Gothic mystery",
      subjects: ["Ghost story", "Governess", "Country house"],
      languages: ["en"],
      language: "en",
      summary: "A young governess arriving at a remote English estate becomes convinced that two children are being haunted.",
      pages: 70,
      readingTracks: ["quick-reads", "classic-fiction", "detective-mystery"],
      coverUrl: "assets/library/covers/reader-the-turn-of-the-screw.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/209",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-turn-of-the-screw.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-enchiridion",
      id: "reader-the-enchiridion",
      source: "bundled",
      collection: "Reader editions",
      title: "The Enchiridion",
      category: "Stoic philosophy",
      subjects: ["Stoicism", "Ethics", "Practical wisdom"],
      languages: ["en"],
      language: "en",
      summary: "A compact manual of Stoic principles on judgement, desire, duty and enduring what lies beyond our control.",
      pages: 12,
      readingTracks: ["growth-ideas", "quick-reads"],
      coverUrl: "assets/library/covers/reader-the-enchiridion.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/45109",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 30 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-enchiridion.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-importance-of-being-earnest",
      id: "reader-the-importance-of-being-earnest",
      source: "bundled",
      collection: "Reader editions",
      title: "The Importance of Being Earnest",
      category: "Classic comedy",
      subjects: ["Comedy of manners", "Identity", "Victorian society"],
      languages: ["en"],
      language: "en",
      summary: "Two friends invent convenient alter egos to escape dull social duties, until their harmless deceptions collide in a sparkling comedy of manners.",
      pages: 45,
      readingTracks: ["quick-reads", "classic-fiction"],
      coverUrl: "assets/library/covers/reader-the-importance-of-being-earnest.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/844",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1.5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/importance-of-being-earnest.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-happy-prince",
      id: "reader-the-happy-prince",
      source: "bundled",
      collection: "Reader editions",
      title: "The Happy Prince and Other Tales",
      category: "Fairy tales",
      subjects: ["Fairy tales", "Compassion", "Selflessness"],
      languages: ["en"],
      language: "en",
      summary: "A gilded statue and a kind swallow bring comfort to a city in need, in this collection of tender and witty fairy tales.",
      pages: 27,
      readingTracks: ["quick-reads", "classic-fiction"],
      coverUrl: "assets/library/covers/reader-the-happy-prince.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/902",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 45 minutes",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-happy-prince.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-prince",
      id: "reader-the-prince",
      source: "bundled",
      collection: "Reader editions",
      title: "The Prince",
      category: "Political thought",
      subjects: ["Political science", "Statecraft", "Renaissance"],
      languages: ["en"],
      language: "en",
      summary: "A compact Renaissance handbook on how rulers acquire, hold and lose power, written with a cool eye for ambition, fortune and the uses of fear.",
      pages: 47,
      readingTracks: ["history-ideas", "growth-ideas"],
      coverUrl: "assets/library/covers/reader-the-prince.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/1232",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1.5 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-prince.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-common-sense",
      id: "reader-common-sense",
      source: "bundled",
      collection: "Reader editions",
      title: "Common Sense",
      category: "Political pamphlet",
      subjects: ["Political science", "American Revolution", "Government"],
      languages: ["en"],
      language: "en",
      summary: "A plain-spoken 1776 argument for independence and self-government, setting out why a small island should not rule a continent.",
      pages: 32,
      readingTracks: ["history-ideas", "growth-ideas"],
      coverUrl: "assets/library/covers/reader-common-sense.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/147",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 1 hour",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/common-sense.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-the-wind-in-the-willows",
      id: "reader-the-wind-in-the-willows",
      source: "bundled",
      collection: "Reader editions",
      title: "The Wind in the Willows",
      category: "Classic adventure",
      subjects: ["Animals", "Friendship", "English countryside"],
      languages: ["en"],
      language: "en",
      summary: "A gentle riverbank friendship carries Mole, Rat and Toad through picnics, motor-cars and one very eventful rescue.",
      pages: 89,
      readingTracks: ["classic-fiction", "quick-reads"],
      coverUrl: "assets/library/covers/reader-the-wind-in-the-willows.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/289",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/the-wind-in-the-willows.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-candide",
      id: "reader-candide",
      source: "bundled",
      collection: "Reader editions",
      title: "Candide, ou l'optimisme",
      category: "French satire",
      subjects: ["Satire", "Optimism", "Travel"],
      languages: ["fr"],
      language: "fr",
      summary: "A sheltered young optimist is hurled into war, disaster and absurdity across Europe, testing whether this is still the best of all possible worlds.",
      pages: 49,
      readingTracks: ["classic-fiction"],
      coverUrl: "assets/library/covers/reader-candide.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/4650",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 2 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/candide.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-faust",
      id: "reader-faust",
      source: "bundled",
      collection: "Reader editions",
      title: "Faust: Der Tragödie erster Teil",
      category: "German tragedy",
      subjects: ["Faust legend", "Ambition", "Temptation"],
      languages: ["de"],
      language: "de",
      summary: "A restless scholar, a wager with a cunning spirit and the pursuit of knowledge and experience collide in a landmark German verse tragedy.",
      pages: 81,
      readingTracks: ["classic-fiction"],
      coverUrl: "assets/library/covers/reader-faust.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/2229",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/faust-der-tragoedie-erster-teil.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-trafalgar",
      id: "reader-trafalgar",
      source: "bundled",
      collection: "Reader editions",
      title: "Trafalgar",
      category: "Spanish sea novel",
      subjects: ["Battle of Trafalgar", "Naval warfare", "Memoir fiction"],
      languages: ["es"],
      language: "es",
      summary: "A young naval officer looks back on his childhood, his first voyage and the Battle of Trafalgar in a vivid Spanish tale of duty and survival.",
      pages: 80,
      readingTracks: ["classic-fiction"],
      coverUrl: "assets/library/covers/reader-trafalgar.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/16961",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "About 3 hours",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/trafalgar.pdf",
        mimeType: "application/pdf"
      }
    },
    {
      key: "reader-i-promessi-sposi",
      id: "reader-i-promessi-sposi",
      source: "bundled",
      collection: "Reader editions",
      title: "I promessi sposi",
      category: "Italian historical novel",
      subjects: ["Lombardy", "Love and separation", "Historical fiction"],
      languages: ["it"],
      language: "it",
      summary: "Two betrothed villagers in seventeenth-century Lombardy are separated by a powerful local lord and endure plague, hunger and war before finding their way back to each other.",
      pages: 334,
      readingTracks: ["classic-fiction"],
      coverUrl: "assets/library/covers/reader-i-promessi-sposi.svg",
      sourceUrl: "https://www.gutenberg.org/ebooks/45334",
      downloadCount: 0,
      copyright: false,
      rights: "Public domain",
      readingTime: "A long read",
      reader: {
        engine: "pdf",
        sourceUrl: "assets/library/i-promessi-sposi.pdf",
        mimeType: "application/pdf"
      }
    }
  ];

  /* Reading tracks are editorial groupings over the bundled free editions.
     They are deliberately separate from catalogue categories: "Quick Reads"
     is about how long a sitting takes, "Classic Fiction" about the kind of
     story, and so on. */
  const readingTracks = [
    {
      key: "quick-reads",
      label: "Quick Reads",
      kicker: "Under 150 pages",
      level: "Easy · one or two sittings",
      blurb: "Short classics you can finish in one or two sittings — perfect for a study break."
    },
    {
      key: "classic-fiction",
      label: "Classic Fiction",
      kicker: "Story first",
      level: "Medium · 150–300 pages",
      blurb: "Adventure, mystery and early science fiction that still reads fast."
    },
    {
      key: "detective-mystery",
      label: "Detective, Spy & Mystery",
      kicker: "Clues & codes",
      level: "Fast plot · 150–300 pages",
      blurb: "Locked rooms, secret agents and impossible crimes — from Baker Street to the Baltic."
    },
    {
      key: "comics-graphic-novels",
      label: "Comics & Graphic Novels",
      kicker: "Panels & ink",
      level: "Visual · read panel by panel",
      blurb: "Newspaper strips, graphic novels and the critics who made comics an art form."
    },
    {
      key: "growth-ideas",
      label: "Student Growth & Ideas",
      kicker: "Think slowly",
      level: "Reflective · short passages",
      blurb: "Stoic philosophy, strategy and focus for exams, work and the rest of life."
    },
    {
      key: "second-half-life",
      label: "The Second Half of Life",
      kicker: "Midlife & meaning",
      level: "Reflective · 128–281 pages",
      blurb: "Jungian psychology, logotherapy and hard-won wisdom on midlife, meaning and growing older."
    },
    {
      key: "history-ideas",
      label: "History & Ideas",
      kicker: "The long view",
      level: "Long read · 300+ pages",
      blurb: "Big histories and civilisational essays that put the present in perspective."
    },
    {
      key: "hindi-sahitya",
      label: "हिंदी साहित्य",
      kicker: "हिंदी में पढ़ें",
      level: "हिंदी · मुफ़्त",
      blurb: "हिंदी की अमर कृतियाँ — मुफ़्त, बिना शुल्क, सीधे ब्राउज़र में।"
    },
    {
      key: "academic",
      label: "Academic",
      kicker: "CSE · Cyber · AI · IoT",
      level: "Course reference · circulation desk",
      blurb: "Textbooks and reference titles for CSE, cyber security, data science, AI, ML and IoT, with real shelf availability and a librarian-managed issue desk.",
      route: "academic"
    }
  ];

  /* Modern bestsellers requested for the premium shelf. These titles are still
     in copyright and no reader copy has been supplied, so they are shown as a
     rights-aware preview only. No full text is bundled or fetched. */
  const premiumSpotlight = [
    {
      key: "spotlight-rich-dad-poor-dad",
      title: "Rich Dad Poor Dad",
      subtitle: "What the Rich Teach Their Kids About Money",
      category: "Personal finance",
      summary: "A memoir-style introduction to financial literacy, assets and the money habits taught at home.",
      coverUrl: "",
      sourceUrl: "https://openlibrary.org/search?q=Rich+Dad+Poor+Dad",
      rights: "Copyrighted"
    },
    {
      key: "spotlight-seven-habits",
      title: "The 7 Habits of Highly Effective People",
      category: "Personal development",
      summary: "A principle-centered approach to personal leadership, priorities and effective relationships.",
      coverUrl: "",
      sourceUrl: "https://openlibrary.org/search?q=The+7+Habits+of+Highly+Effective+People",
      rights: "Copyrighted"
    },
    {
      key: "spotlight-win-friends",
      title: "How to Win Friends and Influence People",
      category: "Communication",
      summary: "Practical advice on listening, appreciation and building cooperative relationships.",
      coverUrl: "",
      sourceUrl: "https://openlibrary.org/search?q=How+to+Win+Friends+and+Influence+People",
      rights: "Copyrighted"
    }
  ];

  /* A curated Hindi shelf. Most titles are public-domain scans hosted by the
     Internet Archive; the local Python backend proxies and caches their text
     so the browser never has to fight Archive.org's CORS rules. A few titles
     are link-only because no clean public-domain text copy was available. */
  const hindiBook = ({ key, title, category, summary, archiveId, externalUrl }) => {
    const detailUrl = archiveId ? `https://archive.org/details/${archiveId}` : externalUrl;
    const reader = archiveId ? {
      engine: "text",
      sourceUrl: `/api/hindi/text/${encodeURIComponent(key)}?raw=1`,
      mimeType: "text/plain; charset=utf-8"
    } : null;
    return {
      key,
      source: "hindi",
      title,
      category,
      language: "hi",
      languages: ["hi"],
      summary,
      coverUrl: "",
      sourceUrl: detailUrl,
      downloadCount: 0,
      copyright: false,
      hindi: true,
      archive: archiveId ? { identifier: archiveId } : null,
      reader
    };
  };

  const hindiBooks = [
    hindiBook({
      key: "hindi-bhagavad-gita",
      title: "श्रीमद्भगवद्गीता",
      category: "भगवद्गीता",
      summary: "कर्म, ज्ञान और भक्ति का अमर संवाद — श्रीकृष्ण और अर्जुन के बीच जीवन के अर्थ पर सरल हिंदी टीका सहित।",
      archiveId: "geeta_202007",
    }),
    hindiBook({
      key: "hindi-valmiki-ramayan",
      title: "रामायण · अयोध्याकांड",
      category: "रामायण",
      summary: "राम के वनवास, भरत के त्याग और अयोध्या की भावनाओं का मार्मिक कांड — संस्कृत श्लोक और हिंदी अनुवाद सहित।",
      archiveId: "ramayan_202005",
    }),
    hindiBook({
      key: "hindi-ramcharitmanas",
      title: "रामचरितमानस",
      category: "रामायण",
      summary: "अवधी की सबसे प्रिय रामकथा — बालकांड से उत्तरकांड तक, दोहा-चौपाई की लय में जीवन की मर्यादा और भक्ति।",
      archiveId: "in.ernet.dli.2015.342236",
    }),
    hindiBook({
      key: "hindi-mahabharat-ashramvasik",
      title: "महाभारत · आश्रमवासिक पर्व",
      category: "महाभारत",
      summary: "युद्ध के बाद हस्तिनापुर के राजा और वनगमन — वृद्धावस्था, राजधर्म और वनप्रस्थ की शिक्षा देने वाला पर्व।",
      archiveId: "15ashramvasikparva",
    }),
    hindiBook({
      key: "hindi-mahabharat-shalya",
      title: "महाभारत · शल्य पर्व",
      category: "महाभारत",
      summary: "कुरुक्षेत्र का निर्णायक संग्राम, शल्य की सेनापतित्व और कर्ण-अर्जुन संघर्ष की गाथा।",
      archiveId: "09shalyaparva",
    }),
    hindiBook({
      key: "hindi-chanakya-niti",
      title: "राजनीति नीति",
      category: "नीति और जीवन",
      summary: "राजनीति, मित्रता, परिश्रम और चरित्र पर कालजयी सूत्र — आज के जीवन में सीधे काम आने वाली नीति।",
      archiveId: "hindi_202507",
    }),
    hindiBook({
      key: "hindi-godaan",
      title: "गोदान",
      category: "उपन्यास",
      summary: "होरी और धनिया की कथा — किसानी, गरीबी, सपनों और सामाजिक बदलाव का हिंदी का सबसे बड़ा महाकाव्यात्मक उपन्यास।",
      archiveId: "godaan-upanyas-premchand-parikalpana",
    }),
    hindiBook({
      key: "hindi-premchand-stories",
      title: "कहानी संग्रह",
      category: "कहानी",
      summary: "ईदगाह, कफन, पूस की रात जैसी कहानियों का संग्रह — आम आदमी की करुणा, हास्य और संघर्ष।",
      archiveId: "StoriesByPremchand",
    }),
    hindiBook({
      key: "hindi-bhagwat-puran",
      title: "भागवत पुराण",
      category: "पुराण",
      summary: "श्रीकृष्ण की लीलाओं, भक्ति और दशावतार की कथाएँ — भारतीय भक्ति परंपरा का हृदय।",
      archiveId: "puran_bhagwat",
    }),
    hindiBook({
      key: "hindi-shiv-puran",
      title: "शिव पुराण",
      category: "पुराण",
      summary: "शिव की महिमा, ज्योतिर्लिंग, सती-कथा और शैव दर्शन — भोले शंकर की कथा का विस्तृत हिंदी वर्णन।",
      archiveId: "puran_shiv",
    }),
    hindiBook({
      key: "hindi-vishnu-puran",
      title: "विष्णु पुराण",
      category: "पुराण",
      summary: "सृष्टि, प्रलय, मन्वंतर और विष्णु के अवतारों की पुराणकथा — ब्रह्मांड के रहस्यों का हिंदी वर्णन।",
      archiveId: "vishnu-puran_hindi",
    }),
    hindiBook({
      key: "hindi-kabir-bijak",
      title: "बीजक",
      category: "कविता और दर्शन",
      summary: "साखी, सबद और रमैनी — सांप्रदायिकता और आडंबर पर तीखा प्रहार, भीतर की खोज का संदेश।",
      archiveId: "bijak",
    }),
    hindiBook({
      key: "hindi-hitopadesh",
      title: "हितोपदेश",
      category: "नीति और जीवन",
      summary: "मित्रता, विवेक और व्यवहार कौशल सिखाने वाली पशु-कथाएँ — पंचतंत्र परंपरा की सरल हिंदी प्रस्तुति।",
      archiveId: "hindi_202408",
    }),
    hindiBook({
      key: "hindi-panchatantra",
      title: "पंचतंत्र की कहानियाँ",
      category: "नीति और जीवन",
      summary: "चालाक लोमड़ी, कौवे और शेर की कहानियों से जीवन की व्यावहारिक बुद्धि — हर उम्र के पाठकों के लिए।",
      archiveId: "panchan-part2",
    }),
    hindiBook({
      key: "hindi-panchatantra-vistar",
      title: "पंचतंत्र · विस्तृत संस्करण",
      category: "नीति और जीवन",
      summary: "पंचतंत्र की अधिक कहानियाँ और विस्तृत टीका — राजनीति, मित्रता और व्यवहारिक ज्ञान का भंडार।",
      archiveId: "panchatantra0000vidy",
    }),
    hindiBook({
      key: "hindi-yoga-vasistha",
      title: "योग वासिष्ठ",
      category: "दर्शन",
      summary: "राम और वसिष्ठ का संवाद — मन, माया, वैराग्य और मुक्ति पर भारतीय दर्शन का सबसे गहरा ग्रंथ।",
      archiveId: "ag-1_20210526_202105",
    }),
    hindiBook({
      key: "hindi-surdas",
      title: "पदावली",
      category: "कविता और दर्शन",
      summary: "कृष्ण-भक्ति की सर्वोत्तम पदावली — वात्सल्य, मिलन और विरह के भावों में डूबी ब्रजभाषा की कविता।",
      archiveId: "dli.language.1229",
    }),
    hindiBook({
      key: "hindi-meera-padawali",
      title: "भक्ति पदावली",
      category: "कविता और दर्शन",
      summary: "गिरधर के प्रति निर्मल भक्ति — राजमहल से वन तक, प्रेम और समर्पण के अमर पद।",
      externalUrl: "https://archive.org/search?query=%E0%A4%AD%E0%A4%95%E0%A5%8D%E0%A4%A4%E0%A4%BF+%E0%A4%AA%E0%A4%A6%E0%A4%BE%E0%A4%B5%E0%A4%B2%E0%A5%80"
    }),
    hindiBook({
      key: "hindi-kautilya-arthashastra",
      title: "अर्थशास्त्र",
      category: "नीति और जीवन",
      summary: "राज्य, अर्थ, न्याय और कूटनीति का प्राचीन भारतीय शास्त्र — राजनीतिक बुद्धि का मूल ग्रंथ।",
      externalUrl: "https://archive.org/search?query=अर्थशास्त्र"
    }),
    hindiBook({
      key: "hindi-garud-puran",
      title: "गरुड़ पुराण",
      category: "पुराण",
      summary: "जीवन, मृत्यु और परलोक की अवधारणा — गरुड़ और विष्णु के संवाद में नैतिकता और कर्म का वर्णन।",
      externalUrl: "https://archive.org/details/full-garuda-puran-in-hindi-mannmandir-garudpuran"
    }),
    hindiBook({
      key: "hindi-charak-samhita",
      title: "आयुर्वेद संहिता",
      category: "आयुर्वेद",
      summary: "आयुर्वेद का आधारभूत ग्रंथ — शरीर, रोग, निदान और स्वस्थ जीवनचर्या पर प्राचीन भारतीय चिकित्सा-दर्शन।",
      archiveId: "in.ernet.dli.2015.342513",
    }),
    hindiBook({
      key: "hindi-divya-darshan",
      title: "दिव्य दर्शन · योग शास्त्र",
      category: "योग और अध्यात्म",
      summary: "योग की वैज्ञानिक विवेचना — ध्यान, संयम और आत्मबोध के साधनों पर प्राचीन शास्त्रों के आधार पर सरल प्रस्तुति।",
      archiveId: "in.ernet.dli.2015.343178",
    }),
    hindiBook({
      key: "hindi-andher-nagari",
      title: "अंधेर नगरी",
      category: "नाटक",
      summary: "राजा की मूर्खता पर तीखा व्यंग्य — मुंशी-विदूषक की बुद्धि और आम आदमी की दशा दिखाने वाला कालजयी हिंदी नाटक।",
      archiveId: "andheri-nagri-opt-1",
    }),
    hindiBook({
      key: "hindi-satya-ke-prayog",
      title: "सत्य के प्रयोग अथवा आत्मकथा",
      category: "आत्मकथा",
      summary: "बाल्यकाल, दक्षिण अफ्रीका, सत्याग्रह और आत्म-संयम की ईमानदार जीवनयात्रा।",
      archiveId: "satyakeprayog-gandhi-h1",
    }),
    hindiBook({
      key: "hindi-purva-madhyakalin-bharat",
      title: "पूर्व मध्यकालीन भारत",
      category: "इतिहास",
      summary: "सातवीं से बारहवीं सदी तक उत्तर भारत का सांस्कृतिक इतिहास — राजवंश, कला, धर्म और समाज का विस्तृत चित्रण।",
      archiveId: "vasudev-upadhyay",
    }),
    hindiBook({
      key: "hindi-bharatiya-vigyan",
      title: "भारतीय विज्ञान की कहानी",
      category: "विज्ञान",
      summary: "प्राचीन भारत की गणित, खगोल, चिकित्सा और तकनीक की यात्रा — सरल भाषा में भारतीय वैज्ञानिक परंपरा।",
      archiveId: "bhartiya-vigyan-ki-kahani-hindi",
    }),
    hindiBook({
      key: "hindi-samagra-vyakarana",
      title: "समग्र हिंदी व्याकरण",
      category: "हिंदी भाषा",
      summary: "हिंदी व्याकरण का संपूर्ण संदर्भ — वर्ण, शब्द, वाक्य, अलंकार और रचना-कौशल पर व्यवस्थित मार्गदर्शन।",
      archiveId: "dli.language.0817",
    }),
    hindiBook({
      key: "hindi-jyotish-ratnakar",
      title: "ज्योतिष रत्नाकर",
      category: "ज्योतिष",
      summary: "ग्रह, राशि, भाव और दशा पर आधारित पारंपरिक भारतीय ज्योतिष का विस्तृत ग्रंथ — शास्त्रीय परंपरा का संदर्भ।",
      archiveId: "jyotish-ratnakar",
    }),
    hindiBook({
      key: "hindi-vigyan-bhairav",
      title: "विज्ञान भैरव तंत्र",
      category: "तंत्र और दर्शन",
      summary: "भैरव और भैरवी के संवाद में चेतना, ध्यान और आत्मबोध के साधन — कश्मीर शैव परंपरा का प्रमुख तंत्र ग्रंथ।",
      archiveId: "vigyan-bhairav-tantra-hindi-book",
    }),
    hindiBook({
      key: "hindi-betal-pachchisi",
      title: "बेताल पच्चीसी",
      category: "कथा",
      summary: "राजा विक्रमादित्य और बेताल की पच्चीस मनोरंजक पहेलियों की कथा — प्रत्येक कहानी में बुद्धि, धर्म और निर्णय की परीक्षा।",
      archiveId: "vetal-pachisi",
    }),
    hindiBook({
      key: "hindi-gaban",
      title: "गबन",
      category: "उपन्यास",
      summary: "एक सरकारी कर्मचारी की महत्वाकांक्षा, रुपये की चोरी और पत्नी की सादगी के बीच फैले नैतिक संघर्ष की कथा — शहरी मध्यवर्ग का यथार्थ चित्रण।",
      archiveId: "gaban-upanyas-hindi",
    }),
    hindiBook({
      key: "hindi-raghuvansh",
      title: "रघुवंश",
      category: "महाकाव्य",
      summary: "रघु वंश के राजाओं की तपस्या, शासन और त्याग की गाथा — संस्कृत महाकाव्य का सरल हिंदी भावानुवाद।",
      archiveId: "raghuvanshsanskritclassicshindi",
    }),
    hindiBook({
      key: "hindi-nirmala",
      title: "निर्मला",
      category: "उपन्यास",
      summary: "सामाजिक रूढ़ियों और अनमेल विवाह के बीच फँसी एक निर्दोष युवती की मार्मिक कथा — स्त्री, परिवार और नैतिकता के प्रश्नों का संवेदनशील चित्रण।",
      archiveId: "nirmala-upanyas-hindi",
    }),
    hindiBook({
      key: "hindi-karmabhoomi",
      title: "कर्मभूमि",
      category: "उपन्यास",
      summary: "स्वाधीनता संग्राम के युग में पिता-पुत्र के टकराव, गरीबों की सेवा और सामाजिक बदलाव की चाह — राजनीति और नैतिकता के द्वंद्व की कथा।",
      archiveId: "karmabhoomi-upanyas-hindi",
    }),
    hindiBook({
      key: "hindi-rangbhoomi",
      title: "रंगभूमि",
      category: "उपन्यास",
      summary: "अंधे भिखारी की हृदय-दृष्टि और जमींदारी-उद्योग के टकराव से बुना गया ग्रामीण भारत का महाकाव्य — न्याय, प्रेम और बलिदान की गाथा।",
      archiveId: "rangbhoomi-upanyas-hindi",
    }),
    hindiBook({
      key: "hindi-devdas",
      title: "देवदास",
      category: "उपन्यास",
      summary: "बाल्यकाल की सखी से बिछड़े एक युवक की टूटती आशा और आत्म-विनाश की यात्रा — प्रेम, गर्व और पश्चाताप की कालजयी कथा।",
      archiveId: "devdashindi",
    }),
    /* The Hindi abridged edition is a supplied PDF rather than an Archive.org
       scan, so it is readable in the PDF engine and free on this shelf. */
    readerEditions.find((book) => book.hindi)
  ].filter(Boolean);

  /* A small bundled shelf used only when Gutendex cannot be reached and no
     cached results exist. These are public-domain public-domain editions
     with cover and text URLs, so the storefront still shows readable books
     instead of an empty error panel. */
  const starterBook = (id, title, category, downloadCount) => ({
    key: `gutenberg-${id}`,
    id,
    source: "gutendex",
    starter: true,
    title,
    category,
    subjects: [],
    languages: ["en"],
    summary: `${title}, a public-domain edition available through ScholarScroll.`,
    coverUrl: "",
    sourceUrl: `https://www.gutenberg.org/ebooks/${id}`,
    downloadCount,
    copyright: false,
    reader: {
      engine: "text",
      sourceUrl: `https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`,
      mimeType: "text/plain; charset=utf-8"
    }
  });

  const offlineStarterBooks = [
    starterBook(1342, "Pride and Prejudice", 72000),
    starterBook(84, "Frankenstein; Or, The Modern Prometheus", 64000),
    starterBook(11, "Alice's Adventures in Wonderland", 59000),
    starterBook(1661, "The Adventures of Sherlock Holmes", 55000),
    starterBook(2701, "Moby Dick; Or, The Whale", 51000),
    starterBook(514, "Little Women", 47000),
    starterBook(35, "The Time Machine", 43000),
    starterBook(55, "The Wonderful Wizard of Oz", 40000),
    starterBook(2680, "Meditations", 37000),
    starterBook(132, "The Art of War", 34000),
    starterBook(205, "Walden", 31000),
    starterBook(174, "The Picture of Dorian Gray", 29000)
  ];

  const languageShelves = {
    "en": {
      "label": "English",
      "count": 63390,
      "books": [
        {
          "key": "gutenberg-1342",
          "id": 1342,
          "source": "gutendex",
          "title": "Pride and Prejudice",
          "category": "Best Books Ever Listings",
          "subjects": [
            "Courtship -- Fiction",
            "Domestic fiction",
            "England -- Fiction",
            "Love stories"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/1342",
          "downloadCount": 208430,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/1342.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-84",
          "id": 84,
          "source": "gutendex",
          "title": "Frankenstein; or, The modern Prometheus",
          "category": "British Literature",
          "subjects": [
            "Frankenstein's monster (Fictitious character) -- Fiction",
            "Frankenstein, Victor (Fictitious character) -- Fiction",
            "Gothic fiction",
            "Horror tales"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/84",
          "downloadCount": 182729,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/84.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-2701",
          "id": 2701,
          "source": "gutendex",
          "title": "Moby Dick; Or, The Whale",
          "category": "Best Books Ever Listings",
          "subjects": [
            "Adventure stories",
            "Ahab, Captain (Fictitious character) -- Fiction",
            "Mentally ill -- Fiction",
            "Psychological fiction"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/2701",
          "downloadCount": 172569,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/2701.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-11",
          "id": 11,
          "source": "gutendex",
          "title": "Alice's Adventures in Wonderland",
          "category": "British Literature",
          "subjects": [
            "Alice (Fictitious character from Carroll) -- Juvenile fiction",
            "Children's stories",
            "Fantasy fiction",
            "Imaginary places -- Juvenile fiction"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/11",
          "downloadCount": 121623,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/11.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-1661",
          "id": 1661,
          "source": "gutendex",
          "title": "The Adventures of Sherlock Holmes",
          "category": "Banned Books from Anne Haight's list",
          "subjects": [
            "Detective and mystery stories, English",
            "Holmes, Sherlock (Fictitious character) -- Fiction",
            "Private investigators -- England -- Fiction"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/1661",
          "downloadCount": 96353,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/1661.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-37683",
          "id": 37683,
          "source": "gutendex",
          "title": "Chambers's Twentieth Century Dictionary (part 1 of 4: A-D)",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "English language -- Dictionaries"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/37683",
          "downloadCount": 94005,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/37683.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-1513",
          "id": 1513,
          "source": "gutendex",
          "title": "Romeo and Juliet",
          "category": "British Literature",
          "subjects": [
            "Conflict of generations -- Drama",
            "Juliet (Fictitious character) -- Drama",
            "Romeo (Fictitious character) -- Drama",
            "Tragedies (Drama)"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/1513",
          "downloadCount": 81893,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/1513.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-345",
          "id": 345,
          "source": "gutendex",
          "title": "Dracula",
          "category": "British Literature",
          "subjects": [
            "Dracula, Count (Fictitious character) -- Fiction",
            "Epistolary fiction",
            "Gothic fiction",
            "Horror tales"
          ],
          "languages": [
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/345",
          "downloadCount": 78131,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/345.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "fr": {
      "label": "French",
      "count": 4269,
      "books": [
        {
          "key": "gutenberg-78027",
          "id": 78027,
          "source": "gutendex",
          "title": "Les enchantements de la forêt",
          "category": "Natural history",
          "subjects": [
            "Natural history -- Outdoor books"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78027",
          "downloadCount": 47001,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78027.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-62215",
          "id": 62215,
          "source": "gutendex",
          "title": "Le Fantôme de l'Opéra",
          "category": "Crime, Thrillers and Mystery",
          "subjects": [
            "Composers -- Fiction",
            "French fiction -- 20th century",
            "Horror tales",
            "Musical fiction"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/62215",
          "downloadCount": 38259,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/62215.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78041",
          "id": 78041,
          "source": "gutendex",
          "title": "En pays lointain",
          "category": "Adventure stories, American",
          "subjects": [
            "Adventure stories, American -- Translations into French",
            "Gold mines and mining -- Fiction",
            "Klondike River Valley (Yukon) -- Fiction",
            "Yukon River Valley (Yukon and Alaska) -- Fiction"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78041",
          "downloadCount": 24825,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78041.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78064",
          "id": 78064,
          "source": "gutendex",
          "title": "Lucifer : roman moderne",
          "category": "French fiction",
          "subjects": [
            "French fiction -- 20th century"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78064",
          "downloadCount": 24659,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78064.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78074",
          "id": 78074,
          "source": "gutendex",
          "title": "Chroniques de J. Froissart, tome 09/13 : 1377-1380 (Depuis la prise de Bergerac jusqu'à la mort de Charles V)",
          "category": "Burgundy (France)",
          "subjects": [
            "Burgundy (France) -- History",
            "Europe -- History -- 476-1492",
            "Flanders -- History",
            "France -- History -- House of Valois, 1328-1589"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78074",
          "downloadCount": 24510,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78074.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78063",
          "id": 78063,
          "source": "gutendex",
          "title": "Le jeune Européen",
          "category": "French essays",
          "subjects": [
            "French essays"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78063",
          "downloadCount": 24508,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78063.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78069",
          "id": 78069,
          "source": "gutendex",
          "title": "Deux générations",
          "category": "Country life",
          "subjects": [
            "Country life -- Russia -- Fiction",
            "Fathers and sons -- Fiction",
            "Hussars -- Fiction",
            "Russia -- Social life and customs -- 19th century -- Fiction"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78069",
          "downloadCount": 24490,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78069.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78021",
          "id": 78021,
          "source": "gutendex",
          "title": "L'imposture",
          "category": "Catholic Church",
          "subjects": [
            "Catholic Church -- Clergy -- Fiction",
            "Paris (France) -- Fiction",
            "Religious fiction"
          ],
          "languages": [
            "fr"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78021",
          "downloadCount": 24441,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78021.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "de": {
      "label": "German",
      "count": 2483,
      "books": [
        {
          "key": "gutenberg-78079",
          "id": 78079,
          "source": "gutendex",
          "title": "Allgemeine Physiologie",
          "category": "Physiology, Comparative",
          "subjects": [
            "Physiology, Comparative"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78079",
          "downloadCount": 24849,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78079.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78026",
          "id": 78026,
          "source": "gutendex",
          "title": "Skizzen einer Fußreise durch Oesterreich, Steiermark, Kärnthen, Salzburg, Berchtesgaden, Tirol und Baiern nach Wien, : nebst einer romantisch pittoresken Darstellung mehrerer Ritterburgen und ihrer Volkssagen, Gebirgsgegenden und Eisglätscher auf dieser Wanderung, unternommen im Jahre 1825 von Joseph Kyselak. (2/2)",
          "category": "Austria",
          "subjects": [
            "Austria -- Description and travel",
            "Berchtesgaden (Germany) -- Description and travel"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78026",
          "downloadCount": 24829,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78026.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78125",
          "id": 78125,
          "source": "gutendex",
          "title": "Liebe ist ewig : Roman",
          "category": "German fiction",
          "subjects": [
            "German fiction -- 20th century"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78125",
          "downloadCount": 24517,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78125.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78056",
          "id": 78056,
          "source": "gutendex",
          "title": "Urwald",
          "category": "Forests and forestry",
          "subjects": [
            "Forests and forestry -- Tropics",
            "Rain forests"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78056",
          "downloadCount": 24205,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78056.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78030",
          "id": 78030,
          "source": "gutendex",
          "title": "Kloster Himmelpforte : Geschichtliches Drama in 4 Akten",
          "category": "Historical drama",
          "subjects": [
            "Historical drama",
            "Luther, Martin, 1483-1546 -- Drama"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78030",
          "downloadCount": 24114,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78030.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-22367",
          "id": 22367,
          "source": "gutendex",
          "title": "Die Verwandlung",
          "category": "German Literature",
          "subjects": [
            "Metamorphosis -- Fiction",
            "Psychological fiction"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/22367",
          "downloadCount": 15564,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/22367.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-66452",
          "id": 66452,
          "source": "gutendex",
          "title": "Die Liebe: Novelle",
          "category": "German Literature",
          "subjects": [
            "Austrian fiction -- 20th century"
          ],
          "languages": [
            "de"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/66452",
          "downloadCount": 14525,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/66452.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-5740",
          "id": 5740,
          "source": "gutendex",
          "title": "Tractatus Logico-Philosophicus",
          "category": "DE Sachbuch",
          "subjects": [
            "Language and languages -- Philosophy",
            "Logic, Symbolic and mathematical"
          ],
          "languages": [
            "de",
            "en"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/5740",
          "downloadCount": 13240,
          "copyright": false,
          "reader": null
        }
      ]
    },
    "es": {
      "label": "Spanish",
      "count": 923,
      "books": [
        {
          "key": "gutenberg-61851",
          "id": 61851,
          "source": "gutendex",
          "title": "El crimen y el castigo",
          "category": "Classics of Literature",
          "subjects": [
            "Crime -- Psychological aspects -- Fiction",
            "Detective and mystery stories",
            "Murder -- Fiction",
            "Psychological fiction"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/61851",
          "downloadCount": 29958,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/61851.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78068",
          "id": 78068,
          "source": "gutendex",
          "title": "Los miserables - Tomo 2 (de 2)",
          "category": "Epic literature",
          "subjects": [
            "Epic literature",
            "Ex-convicts -- Fiction",
            "Historical fiction",
            "Orphans -- Fiction"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78068",
          "downloadCount": 25344,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78068.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78052",
          "id": 78052,
          "source": "gutendex",
          "title": "Andanzas y visiones españolas",
          "category": "Spain",
          "subjects": [
            "Spain -- Description and travel"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78052",
          "downloadCount": 24924,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78052.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-2000",
          "id": 2000,
          "source": "gutendex",
          "title": "Don Quijote",
          "category": "6 Best Loved Spanish Literary Classics",
          "subjects": [
            "Knights and knighthood -- Spain -- Fiction",
            "Picaresque literature",
            "Romances",
            "Spain -- Social life and customs -- 16th century -- Fiction"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/2000",
          "downloadCount": 23030,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/2000.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-58221",
          "id": 58221,
          "source": "gutendex",
          "title": "La Odisea",
          "category": "Classics of Literature",
          "subjects": [
            "Epic poetry, Greek -- Translations into Spanish",
            "Odysseus, King of Ithaca (Mythological character)"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/58221",
          "downloadCount": 7904,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/58221.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-21144",
          "id": 21144,
          "source": "gutendex",
          "title": "Las Fábulas de Esopo, Vol. 03",
          "category": "Fables, Greek",
          "subjects": [
            "Fables, Greek -- Translations into Spanish"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/21144",
          "downloadCount": 7219,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/files/21144/21144-readme.txt",
            "mimeType": "text/plain; charset=us-ascii"
          }
        },
        {
          "key": "gutenberg-20738",
          "id": 20738,
          "source": "gutendex",
          "title": "Diccionario Ingles-Español-Tagalog: Con partes de la oracion y pronunciacion figurada",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "English language -- Dictionaries -- Polyglot",
            "English language -- Dictionaries -- Spanish",
            "English language -- Dictionaries -- Tagalog"
          ],
          "languages": [
            "en",
            "es",
            "tl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/20738",
          "downloadCount": 6454,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/20738.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-21143",
          "id": 21143,
          "source": "gutendex",
          "title": "Las Fábulas de Esopo, Vol. 01",
          "category": "Fables, Greek",
          "subjects": [
            "Fables, Greek -- Translations into Spanish"
          ],
          "languages": [
            "es"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/21143",
          "downloadCount": 5410,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/files/21143/21143-readme.txt",
            "mimeType": "text/plain; charset=us-ascii"
          }
        }
      ]
    },
    "it": {
      "label": "Italian",
      "count": 1119,
      "books": [
        {
          "key": "gutenberg-61885",
          "id": 61885,
          "source": "gutendex",
          "title": "Ricordi d'infanzia e di scuola: seguìti da Bambole e marionette, Gente minima, Piccoli studenti, Adolescenti, Due di spade e due di cuori",
          "category": "Biographies",
          "subjects": [
            "De Amicis, Edmondo, 1846-1908"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/61885",
          "downloadCount": 9700,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/61885.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-1012",
          "id": 1012,
          "source": "gutendex",
          "title": "La Divina Commedia di Dante",
          "category": "Banned Books from Anne Haight's list",
          "subjects": [
            "Epic poetry, Italian",
            "Italian poetry -- To 1400"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/1012",
          "downloadCount": 9121,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/1012.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-44549",
          "id": 44549,
          "source": "gutendex",
          "title": "Il libro di Sidrach: testo inedito del secolo XIV: pubblicato da Adolfo Bartoli",
          "category": "History - Medieval/Middle Ages",
          "subjects": [
            "Civilization, Medieval -- Early works to 1800",
            "Encyclopedias and dictionaries -- Early works to 1600",
            "Science, Medieval -- Early works to 1800"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/44549",
          "downloadCount": 5239,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/44549.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-19517",
          "id": 19517,
          "source": "gutendex",
          "title": "Le avventure di Pinocchio",
          "category": "IT Letteratura per ragazzi",
          "subjects": [
            "Fairy tales",
            "Pinocchio (Fictitious character) -- Juvenile fiction",
            "Puppets -- Juvenile fiction"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/19517",
          "downloadCount": 4827,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/files/19517/19517.txt",
            "mimeType": "text/plain; charset=us-ascii"
          }
        },
        {
          "key": "gutenberg-52484",
          "id": 52484,
          "source": "gutendex",
          "title": "Le avventure di Pinocchio: Storia di un burattino",
          "category": "Children & Young Adult Reading",
          "subjects": [
            "Fairy tales",
            "Pinocchio (Fictitious character) -- Juvenile fiction",
            "Puppets -- Juvenile fiction"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/52484",
          "downloadCount": 3543,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/52484.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-38720",
          "id": 38720,
          "source": "gutendex",
          "title": "L'amore che torna: romanzo",
          "category": "Novels",
          "subjects": [
            "Italian fiction"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/38720",
          "downloadCount": 3302,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/38720.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-25178",
          "id": 25178,
          "source": "gutendex",
          "title": "Damiano: Storia di una povera famiglia",
          "category": "Novels",
          "subjects": [
            "Fiction"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/25178",
          "downloadCount": 3251,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/25178.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-38628",
          "id": 38628,
          "source": "gutendex",
          "title": "Vecchie storie d'amore",
          "category": "Romance",
          "subjects": [
            "Fiction",
            "Short stories, Italian"
          ],
          "languages": [
            "it"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/38628",
          "downloadCount": 3183,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/38628.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "pt": {
      "label": "Portuguese",
      "count": 657,
      "books": [
        {
          "key": "gutenberg-62383",
          "id": 62383,
          "source": "gutendex",
          "title": "A Biblia Sagrada, Contendo o Velho e o Novo Testamento",
          "category": "Religion/Spirituality",
          "subjects": [
            "Bible"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/62383",
          "downloadCount": 47118,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/62383.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-55752",
          "id": 55752,
          "source": "gutendex",
          "title": "Dom Casmurro",
          "category": "Novels",
          "subjects": [
            "Adultery -- Fiction",
            "Authorship -- Fiction",
            "Catholic Church -- Fiction",
            "Reminiscing in old age -- Fiction"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/55752",
          "downloadCount": 5409,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/55752.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-31552",
          "id": 31552,
          "source": "gutendex",
          "title": "Novo dicionário da língua portuguesa",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "Portuguese language -- Dictionaries"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/31552",
          "downloadCount": 5369,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/31552.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-3333",
          "id": 3333,
          "source": "gutendex",
          "title": "Os Lusíadas",
          "category": "Classics of Literature",
          "subjects": [
            "Epic poetry, Portuguese",
            "Explorers -- Portugal -- Poetry",
            "Gama, Vasco da, 1469-1524 -- Poetry",
            "India -- Discovery and exploration -- Poetry"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/3333",
          "downloadCount": 3735,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/3333.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-54829",
          "id": 54829,
          "source": "gutendex",
          "title": "Memorias Posthumas de Braz Cubas",
          "category": "Novels",
          "subjects": [
            "Brazil -- Fiction",
            "Dead -- Fiction",
            "Humorous stories",
            "Rich people -- Fiction"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/54829",
          "downloadCount": 2827,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/54829.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-23400",
          "id": 23400,
          "source": "gutendex",
          "title": "A Lenda da Meia-Noite",
          "category": "Mythology, Legends & Folklore",
          "subjects": [
            "Portuguese fiction -- 19th century"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/23400",
          "downloadCount": 2240,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/23400.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-40409",
          "id": 40409,
          "source": "gutendex",
          "title": "Os Maias: episodios da vida romantica",
          "category": "Novels",
          "subjects": [
            "Portugal -- Fiction"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/40409",
          "downloadCount": 2083,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/40409.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-22044",
          "id": 22044,
          "source": "gutendex",
          "title": "Indice chronologico dos factos mais notaveis da Historia do Brasil: desde seu descobrimento em 1500 até 1849",
          "category": "History - Other",
          "subjects": [
            "Brazil -- History"
          ],
          "languages": [
            "pt"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/22044",
          "downloadCount": 1943,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/22044.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "nl": {
      "label": "Dutch",
      "count": 1127,
      "books": [
        {
          "key": "gutenberg-76280",
          "id": 76280,
          "source": "gutendex",
          "title": "Mathias Sandorf [1] : Een verijdelde samenzwering; Dokter Antekirrt",
          "category": "Adventure",
          "subjects": [
            "Betrayal -- Fiction",
            "Retribution -- Fiction"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76280",
          "downloadCount": 4939,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76280.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76346",
          "id": 76346,
          "source": "gutendex",
          "title": "Nieuw Utopia",
          "category": "Novels",
          "subjects": [
            "Dutch fiction -- 20th century",
            "Speculative fiction"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76346",
          "downloadCount": 4768,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76346.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76186",
          "id": 76186,
          "source": "gutendex",
          "title": "Lord Lister No. 0032: De blauwe dood",
          "category": "Crime, Thrillers and Mystery",
          "subjects": [
            "Detective and mystery stories -- Periodicals",
            "Dime novels -- Periodicals"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76186",
          "downloadCount": 4745,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76186.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76187",
          "id": 76187,
          "source": "gutendex",
          "title": "Lord Lister No. 0126: Het politieraadsel",
          "category": "Adventure",
          "subjects": [
            "Detective and mystery stories -- Periodicals",
            "Dime novels -- Periodicals"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76187",
          "downloadCount": 4655,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76187.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-22722",
          "id": 22722,
          "source": "gutendex",
          "title": "Woordenlijst voor de spelling der Nederlandsche Taal: Met aanwijzing van de geslachten der naamwoorden en de vervoeging der werkwoorden",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "Dutch language -- Orthography and spelling"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/22722",
          "downloadCount": 4461,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/22722.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76865",
          "id": 76865,
          "source": "gutendex",
          "title": "Lord Lister No. 0334: Onder de goudzoekers",
          "category": "Adventure",
          "subjects": [
            "Detective and mystery stories -- Periodicals",
            "Dime novels -- Periodicals"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76865",
          "downloadCount": 4239,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76865.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76761",
          "id": 76761,
          "source": "gutendex",
          "title": "Lord Lister No. 0033: De Alarmkreet",
          "category": "Adventure",
          "subjects": [
            "Detective and mystery stories -- Periodicals",
            "Dime novels -- Periodicals"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76761",
          "downloadCount": 4179,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76761.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-76765",
          "id": 76765,
          "source": "gutendex",
          "title": "Lord Lister No. 0333: De liefde van een bokser",
          "category": "Adventure",
          "subjects": [
            "Detective and mystery stories -- Periodicals",
            "Dime novels -- Periodicals"
          ],
          "languages": [
            "nl"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/76765",
          "downloadCount": 4169,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/76765.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "fi": {
      "label": "Finnish",
      "count": 3702,
      "books": [
        {
          "key": "gutenberg-78071",
          "id": 78071,
          "source": "gutendex",
          "title": "Kaksi morsianta : Yksinäytöksinen pila",
          "category": "Comedy plays",
          "subjects": [
            "Comedy plays",
            "Finnish drama -- 20th century",
            "One-act plays"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78071",
          "downloadCount": 24413,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78071.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78058",
          "id": 78058,
          "source": "gutendex",
          "title": "Lintukoto : Muutamia päiväkirjan lehtiä",
          "category": "Finnish fiction",
          "subjects": [
            "Finnish fiction -- 20th century",
            "Short stories, Finnish"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78058",
          "downloadCount": 24382,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78058.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78007",
          "id": 78007,
          "source": "gutendex",
          "title": "Vanhaa viinaa uudessa leilissä : Pakinoita",
          "category": "Finnish wit and humor",
          "subjects": [
            "Finnish wit and humor"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78007",
          "downloadCount": 24363,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78007.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78049",
          "id": 78049,
          "source": "gutendex",
          "title": "Sointula : Kolminäytöksinen näytelmä",
          "category": "Finnish drama",
          "subjects": [
            "Finnish drama -- 20th century"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78049",
          "downloadCount": 24342,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78049.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78018",
          "id": 78018,
          "source": "gutendex",
          "title": "Karavaani ja muita juttuja",
          "category": "Finnish fiction",
          "subjects": [
            "Finnish fiction -- 20th century",
            "Short stories, Finnish"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78018",
          "downloadCount": 24316,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78018.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78097",
          "id": 78097,
          "source": "gutendex",
          "title": "Kevättuulahduksia : Runokokoelma",
          "category": "Finnish poetry",
          "subjects": [
            "Finnish poetry -- 19th century"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78097",
          "downloadCount": 24314,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78097.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78042",
          "id": 78042,
          "source": "gutendex",
          "title": "Ihmisvihaaja : Viisinäytöksinen huvinäytelmä",
          "category": "Comedy plays",
          "subjects": [
            "Comedy plays",
            "France -- Social life and customs -- 17th century -- Drama",
            "Man-woman relationships -- Drama"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78042",
          "downloadCount": 24311,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78042.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-78070",
          "id": 78070,
          "source": "gutendex",
          "title": "Velisurmaaja : Kolmenäytöksinen murhenäytelmä",
          "category": "Finnish drama",
          "subjects": [
            "Finnish drama -- 20th century",
            "Tragedies (Drama)"
          ],
          "languages": [
            "fi"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/78070",
          "downloadCount": 24195,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/78070.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "sv": {
      "label": "Swedish",
      "count": 257,
      "books": [
        {
          "key": "gutenberg-65580",
          "id": 65580,
          "source": "gutendex",
          "title": "Carl Svenske: Historisk berättelse från frihetstiden",
          "category": "Historical Novels",
          "subjects": [
            "Historical fiction",
            "Sweden -- Fiction"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/65580",
          "downloadCount": 3458,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/65580.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-74639",
          "id": 74639,
          "source": "gutendex",
          "title": "Fröken Liwin",
          "category": "Foster children",
          "subjects": [
            "Foster children -- Fiction",
            "Mothers and daughters -- Fiction",
            "Swedish fiction -- 20th century",
            "Unmarried mothers -- Fiction"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/74639",
          "downloadCount": 1584,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/74639.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-26479",
          "id": 26479,
          "source": "gutendex",
          "title": "I Utvecklingstid: En berättelse om flickor",
          "category": "Children & Young Adult Reading",
          "subjects": [
            "Girls -- Juvenile fiction",
            "Swedes -- Finland -- Social life and customs -- Juvenile fiction"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/26479",
          "downloadCount": 1516,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/26479.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-62806",
          "id": 62806,
          "source": "gutendex",
          "title": "Kåtornas folk",
          "category": "Novels",
          "subjects": [
            "Lapland -- Description and travel",
            "Sami (European people)"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/62806",
          "downloadCount": 1362,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/62806.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-51613",
          "id": 51613,
          "source": "gutendex",
          "title": "Engelsk-Svensk och Svensk-Engelsk Ordbok Med Fullständig Uttalsbeteckning",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "English language -- Dictionaries -- Swedish",
            "Swedish language -- Dictionaries -- English",
            "Swedish language -- Glossaries, vocabularies, etc."
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/51613",
          "downloadCount": 1360,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/51613.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-48961",
          "id": 48961,
          "source": "gutendex",
          "title": "En piga bland pigor",
          "category": "Adventure",
          "subjects": [
            "Farm life -- Sweden",
            "Household employees -- Sweden"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/48961",
          "downloadCount": 1288,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/48961.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-48964",
          "id": 48964,
          "source": "gutendex",
          "title": "Ett pennskaft som piga",
          "category": "Humour",
          "subjects": [
            "Nordström, Ester Blenda, 1891-1948. En piga bland pigor"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/48964",
          "downloadCount": 1160,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/48964.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-28473",
          "id": 28473,
          "source": "gutendex",
          "title": "Boken om lille-bror: Ett äktenskaps roman",
          "category": "Novels",
          "subjects": [
            "Domestic fiction",
            "Married people -- Fiction",
            "Sweden -- Fiction"
          ],
          "languages": [
            "sv"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/28473",
          "downloadCount": 1147,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/28473.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    },
    "la": {
      "label": "Latin",
      "count": 146,
      "books": [
        {
          "key": "gutenberg-218",
          "id": 218,
          "source": "gutendex",
          "title": "C. Iuli Caesaris De Bello Gallico, I-IV",
          "category": "History - Ancient",
          "subjects": [
            "Gaul -- History -- Gallic Wars, 58-51 B.C."
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/218",
          "downloadCount": 1760,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/218.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-226",
          "id": 226,
          "source": "gutendex",
          "title": "Cicero's Orations",
          "category": "Essays, Letters & Speeches",
          "subjects": [
            "Rome -- History -- 53-44 B.C. -- Sources",
            "Speeches, addresses, etc., Latin"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/226",
          "downloadCount": 1337,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/226.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-227",
          "id": 227,
          "source": "gutendex",
          "title": "Aeneidos",
          "category": "Best Books Ever Listings",
          "subjects": [
            "Aeneas (Legendary character) -- Poetry",
            "Epic poetry, Latin",
            "Legends -- Rome -- Poetry"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/227",
          "downloadCount": 8361,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/227.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-229",
          "id": 229,
          "source": "gutendex",
          "title": "The Bucolics and Eclogues",
          "category": "Classics of Literature",
          "subjects": [
            "Country life -- Rome -- Poetry",
            "Pastoral poetry, Latin"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/229",
          "downloadCount": 1190,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/229.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-231",
          "id": 231,
          "source": "gutendex",
          "title": "Georgicon",
          "category": "Classics of Literature",
          "subjects": [
            "Agriculture -- Poetry",
            "Didactic poetry, Latin"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/231",
          "downloadCount": 1228,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/231.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-237",
          "id": 237,
          "source": "gutendex",
          "title": "Sexti Properti Elegiarvm: Liber Primvs",
          "category": "Classics of Literature",
          "subjects": [
            "Elegiac poetry, Latin",
            "Latin poetry",
            "Love poetry, Latin",
            "Man-woman relationships -- Poetry"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/237",
          "downloadCount": 664,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/237.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-607",
          "id": 607,
          "source": "gutendex",
          "title": "Die Augsburger Confession",
          "category": "History - Early Modern (c. 1450-1750)",
          "subjects": [
            "Lutheran Church -- Doctrines",
            "Theology, Doctrinal"
          ],
          "languages": [
            "de",
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/607",
          "downloadCount": 602,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/607.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        },
        {
          "key": "gutenberg-825",
          "id": 825,
          "source": "gutendex",
          "title": "Latin Vulgate, Bible Book Titles and Names",
          "category": "Encyclopedias/Dictionaries/Reference",
          "subjects": [
            "Bible"
          ],
          "languages": [
            "la"
          ],
          "summary": "A public-domain title available through ScholarScroll.",
          "coverUrl": "",
          "sourceUrl": "https://www.gutenberg.org/ebooks/825",
          "downloadCount": 681,
          "copyright": false,
          "reader": {
            "engine": "text",
            "sourceUrl": "https://www.gutenberg.org/ebooks/825.txt.utf-8",
            "mimeType": "text/plain; charset=utf-8"
          }
        }
      ]
    }
  };

  /* Reader editions join the language shelf that matches their language, so the
     language filter and the catalog's first paint include them. */
  readerEditions.forEach((book) => {
    if (book.hindi) return;
    const languages = Array.isArray(book.languages) && book.languages.length
      ? book.languages
      : [book.language];
    languages.forEach((language) => {
      if (languageShelves[language]) languageShelves[language].books.push(book);
    });
  });

  const users = [
    {
      id: "student-maya",
      name: "Maya Chen",
      email: "maya@scholarscroll.local",
      role: "student",
      initials: "MC",
      demoPassword: "reader2026",
      recoveryPassword: "reader2026",
      securityQuestion: "What is your favourite book?",
      securityAnswerHash: "2fef76f13e3b4241bcd9ab803c3934f6e91018be8b78045737cdc591ecbece14",
      passwordHash: "79ff5644f062a15f804fa0c478d8c70e96be9948572d8965b0a2b19697c201c7"
    },
    {
      id: "admin-elena",
      name: "Elena Brooks",
      email: "elena@scholarscroll.local",
      role: "admin",
      initials: "EB",
      demoPassword: "admin2026",
      recoveryPassword: "admin2026",
      securityQuestion: "What is your favourite city?",
      securityAnswerHash: "6089854c94ca5454b76be6752c562901a985f64c9a946f62976aeab593b83161",
      passwordHash: "6051fc84a7a0d74c225fb18a496b09952da5642e60723ecae543298edd7d82d6"
    },
    {
      id: "owner-scholarscroll",
      name: "Library Owner",
      email: "owner@scholarscroll",
      role: "admin",
      owner: true,
      initials: "LO",
      demoPassword: "ScholarOwner@2026",
      recoveryPassword: "ScholarOwner@2026",
      securityQuestion: "What is your favourite library?",
      securityAnswerHash: "b718f1354f7247312eca086d9a024afe5fa717ddea5adeddd6f12bcf945b2e8c",
      passwordHash: "cba026ec70f6e0b18c9177a70e0c31170c98e1d79ea38557428f5e24119893b3"
    }
  ];

  const createInitialState = () => ({
    schemaVersion: 8,
    session: { currentUserId: null, authenticatedAt: null },
    /* Accounts created on this device when the Python server is unavailable.
       Password hashes and recovery answers live here so sign-in still works
       after a reload on the static deployment. */
    localAccounts: [],
    /* Per-email recovery counters: failed answers, OTP windows and the 24-hour
       lockout after repeated invalid attempts. */
    authRecovery: {},
    catalogRecords: {},
    customBooks: [],
    readingActivity: {
      "student-maya": {
        "gutenberg-1342": {
          source: "gutendex",
          sourceId: 1342,
          startedAt: isoFromNow(-8),
          lastReadAt: isoFromNow(-1),
          completedAt: isoFromNow(-1),
          progress: 100,
          book: seedBooks["gutenberg-1342"]
        },
        "gutenberg-84": {
          source: "gutendex",
          sourceId: 84,
          startedAt: isoFromNow(-10),
          lastReadAt: isoFromNow(-4),
          completedAt: isoFromNow(-4),
          progress: 100,
          book: seedBooks["gutenberg-84"]
        }
      },
      "admin-elena": {}
    },
    /* One key per local calendar day on which the member read something. */
    readingDays: {
      "student-maya": [dayFromNow(-4), dayFromNow(-3), dayFromNow(-2), dayFromNow(-1), dayFromNow(0)],
      "admin-elena": []
    },
    /* One yearly reading goal per member, for the current calendar year. */
    readingGoals: {
      "student-maya": { year: new Date().getFullYear(), target: 12 }
    },
    readerState: {},
    savedBooks: {
      "student-maya": [],
      "admin-elena": []
    },
    /* Full snapshots so a saved title still renders without the API. */
    savedBookRecords: {
      "student-maya": {},
      "admin-elena": {}
    },
    achievements: [],
    badges: [],
    /* Paid premium access per member: an active Complete Premium window,
       timed single-book passes (plus legacy lifetime unlocks kept so no reader
       loses access they already bought). */
    premiumAccess: {
      "student-maya": { monthlyUntil: null, lifetimeAll: false, books: {} },
      "admin-elena": { monthlyUntil: null, lifetimeAll: false, books: {} }
    },
    /* Local demo order ledger. No real payment is processed. */
    orders: [],
    /* Device sessions used to enforce the two-device limit per account. */
    deviceSessions: {
      "student-maya": [],
      "admin-elena": []
    },
    /* Discount vouchers issued with certificates, keyed by certificate ID. */
    rewardClaims: {},
    /* Academic circulation. Bundled records live in js/academic.js; this list
       holds only books published from the librarian desk. Loans are kept in
       one flat ledger so a student and a librarian see the same record. */
    academicBooks: [],
    academicCounts: {},
    /* Readers connect to one institution with the join code the librarian
       shares. The roster is what the desk reviews, including the class or
       branch details and the last time each reader opened the library. */
    academicMembers: [
      {
        id: "member-student-maya",
        userId: "student-maya",
        libraryCode: "SC-ACAD",
        name: "Maya Chen",
        email: "maya@scholarscroll.local",
        role: "college",
        className: "",
        section: "",
        branch: "",
        erpId: "",
        cardNumber: "",
        remindersEnabled: true,
        verified: true,
        status: "active",
        joinedAt: isoFromNow(-45),
        lastAccessAt: isoFromNow(-1)
      }
    ],
    /* Code-gated templates, test papers and practice sheets published by a
       librarian. Only members of the same library code can open them. */
    academicResources: [
      {
        id: "resource-demo-ostep-practice",
        libraryCode: "SC-ACAD",
        title: "Operating Systems practice sheet",
        type: "practice-sheet",
        subject: "Operating systems",
        description: "Chapter-by-chapter OSTEP homework prompts for revision before the systems paper.",
        url: "https://pages.cs.wisc.edu/~remzi/OSTEP/Homework/homework.html",
        addedBy: "admin-elena",
        addedAt: isoFromNow(-12)
      },
      {
        id: "resource-demo-dbms-template",
        libraryCode: "SC-ACAD",
        title: "DBMS normalisation checklist",
        type: "template",
        subject: "Databases",
        description: "A one-page checklist for functional dependencies, normal forms and schema review.",
        url: "https://www.db-book.com/",
        addedBy: "admin-elena",
        addedAt: isoFromNow(-8)
      }
    ],
    /* A local outbox of reminder emails. The optional backend can deliver the
       same notes over SMTP; static mode keeps them here as a readable record. */
    academicReminders: [],
    academicLoans: [
      {
        id: "loan-demo-maya-algorithms",
        bookKey: "academic-introduction-to-algorithms",
        bookTitle: "Introduction to Algorithms",
        userId: "student-maya",
        studentName: "Maya Chen",
        erpId: "",
        email: "maya@scholarscroll.local",
        pickupDate: dayFromNow(-5),
        dueAt: isoFromNow(5),
        returnedAt: null,
        status: "active",
        purpose: "Algorithms revision for the end-semester paper.",
        format: "physical",
        finePerDay: 5,
        createdAt: isoFromNow(-6),
        source: "demo"
      },
      {
        id: "loan-demo-maya-networks",
        bookKey: "academic-computer-networks",
        bookTitle: "Computer Networks",
        userId: "student-maya",
        studentName: "Maya Chen",
        erpId: "",
        email: "maya@scholarscroll.local",
        pickupDate: dayFromNow(-20),
        dueAt: isoFromNow(-3),
        returnedAt: null,
        status: "active",
        purpose: "Lab assignment on routing protocols.",
        format: "physical",
        finePerDay: 5,
        createdAt: isoFromNow(-21),
        source: "demo"
      }
    ],
    libraryProfile: {
      name: "ScholarScroll Academic Library",
      kind: "College library",
      code: "SC-ACAD",
      erpPattern: "^[A-Z0-9][A-Z0-9-]{3,31}$",
      erpHint: "Your institution's ERP or student ID (4-32 letters, digits or dashes)",
      defaultLoanDays: 14,
      finePerDay: 5,
      contactEmail: "library@scholarscroll.local",
      maxLoans: 4,
      reminderDaysBefore: 2
    },
    preferences: {
      searchQuery: "",
      shareBaseUrl: "",
      reader: {
        fontSize: 1,
        theme: "paper",
        lineHeight: 1.95,
        pdfZoom: 1,
        zoomExplicit: false,
        layout: "auto",
        layoutExplicit: false,
        rotation: 0,
        autoRotate: false
      }
    }
  });

  window.LibraryConfig = Object.freeze({
    APP_NAME: "ScholarScroll",
    APP_TAGLINE: "Online Student Library",
    DEMO_MODE: true,
    STATE_KEY: "scholarscroll-library-v8",
    LEGACY_STATE_KEYS: [
      "scholarscroll-library-v7",
      "scholarscroll-library-v6",
      "lumina-live-library-v5",
      "lumina-library-dashboard-v4",
      "lumina-library-dashboard-v3"
    ],
    SCHEMA_VERSION: 8,
    /* The Python backend is probed at same-origin /api, then at this port. */
    BACKEND_PORT: 8000,
    GUTENDEX_BASE_URL: "https://gutendex.com/books/",
    TEXT_PROXY_BASE_URL: "https://r.jina.ai/",
    /* Same-origin proxy deployed with this site (api/text.js). Local static
       servers answer 404, which just moves the reader to its mirror chain. */
    TEXT_PROXY_ENDPOINT: "/api/text?url=",
    /* Gutenberg answers www.gutenberg.org with 503 for most text and cover
       requests; the pglaf mirror is the reliable host. */
    TEXT_MIRROR_TEMPLATE: "https://gutenberg.pglaf.org/cache/epub/{id}/pg{id}.txt",
    TEXT_CACHE_NAME: "scholarscroll-text-v1",
    PDF_JS_VERSION: "6.4.299",
    CACHE_DATABASE_NAME: "scholarscroll-document-cache",
    CACHE_STORE_NAME: "documents",
    MAX_TEXT_BYTES: 12 * 1024 * 1024,
    MAX_PDF_BYTES: 50 * 1024 * 1024,
    AVID_READER_TARGET: 3,
    AVID_READER_WINDOW_DAYS: 7,
    STREAK_MILESTONES: [1, 7, 30, 180, 365],
    /* Reader motto shown on the dashboard, kept to a short, calm pair. */
    DASHBOARD_QUOTES: [
      {
        text: "One best book is equal to a hundred good friends, but one good friend is equal to a library.",
      },
      {
        text: "Arise, awake, and stop not till the goal is reached.",
      }
    ],
    CERTIFICATE_REWARD_DAYS: 7,
    /* Paid premium plans (local demo prices, Indian rupees). */
    PREMIUM_PLANS: [
      {
        id: "single",
        name: "Single book pass",
        price: 50,
        priceSuffix: "for 2 weeks",
        scope: "book",
        durationDays: 14,
        tagline: "One book for 2 weeks.",
        detail: "Pick any one readable premium title and read it for 2 weeks (14 days)."
      },
      {
        id: "monthly",
        name: "Complete Premium · 1 month",
        price: 150,
        priceSuffix: "for 1 month",
        scope: "all",
        durationDays: 30,
        tagline: "Complete Premium section for 1 month.",
        detail: "Every premium book and PDF edition for 30 days. Renews only when you choose."
      },
      {
        id: "yearly",
        name: "Complete Premium · 1 year",
        price: 1000,
        priceSuffix: "for 1 year",
        scope: "all",
        durationDays: 365,
        tagline: "Complete Premium section for 1 year.",
        detail: "Every premium book and PDF edition for 365 days. One payment, no auto-renewal."
      }
    ],
    VOUCHER_PERCENTS: [5, 10, 15, 20, 25, 30],
    VOUCHER_VALID_DAYS: 7,
    MAX_DEVICES: 2,
    PREMIUM_BOOKS: premiumBooks,
    PREMIUM_SPOTLIGHT: premiumSpotlight,
    HINDI_BOOKS: hindiBooks,
    READER_EDITIONS: readerEditions,
    READING_TRACKS: readingTracks,
    CATALOG_EXTRA_BOOKS: readerEditions.filter((book) => !book.hindi),
    LANGUAGE_SHELVES: languageShelves,
    hindiBooks,
    languageShelves,
    OFFLINE_STARTER_BOOKS: offlineStarterBooks,
    DAY_IN_MS,
    dayKey,
    seedBooks,
    premiumBooks,
    users,
    createInitialState
  });
})();
