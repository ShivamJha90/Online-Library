/*
 * ScholarScroll Academic Library
 * -------------------------------
 * A self-contained academic catalogue and circulation model. The bundled
 * records describe real course-reference titles; only the open-access
 * editions link to a digital copy, and every other title is a physical
 * circulation record. A librarian can add more titles from the desk.
 *
 * This module deliberately has no dependency on app.js. It exposes plain data
 * and small pure helpers so the UI, the local demo store and the optional
 * Python/SQLite backend all speak the same language.
 */
(() => {
  "use strict";

  const SUBJECTS = [
    { key: "all", label: "All subjects", short: "All" },
    { key: "CSE", label: "Computer Science & Engineering", short: "CSE" },
    { key: "Cyber Security", label: "Cyber Security", short: "Cyber" },
    { key: "Data Science", label: "Data Science", short: "Data" },
    { key: "AI", label: "Artificial Intelligence", short: "AI" },
    { key: "ML", label: "Machine Learning", short: "ML" },
    { key: "IoT", label: "Internet of Things", short: "IoT" },
    { key: "Mathematics", label: "Mathematics", short: "Math" },
    { key: "Physics", label: "Physics", short: "Physics" },
    { key: "Chemistry", label: "Chemistry", short: "Chem" },
    { key: "Electrical Engineering", label: "Electrical Engineering", short: "EEE" },
    { key: "Electronics", label: "Electronics", short: "ECE" }
  ];

  const DEFAULT_PROFILE = {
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
  };

  const RESOURCE_TYPES = [
    { key: "test-paper", label: "Test paper" },
    { key: "practice-sheet", label: "Practice sheet" },
    { key: "template", label: "Template" },
    { key: "notes", label: "Lecture notes" },
    { key: "book", label: "Book / PDF" },
    { key: "other", label: "Other resource" }
  ];

  const MEMBER_ROLES = [
    { key: "school", label: "School student" },
    { key: "college", label: "College student" },
    { key: "public", label: "Public member" }
  ];

  const cover = (key) => `assets/academic/covers/${key}.svg`;

  const book = (record) => Object.freeze({
    source: "academic",
    collection: "Academic library",
    languages: ["en"],
    language: "en",
    readingTracks: ["academic"],
    // Bundled titles point at editions the publisher already makes public.
    // Desk-published digital loans stay locked until a librarian approves one.
    openAccess: true,
    coverUrl: cover(record.key),
    ...record
  });

  const BOOKS = [
    book({
      key: "academic-introduction-to-algorithms",
      id: "academic-introduction-to-algorithms",
      title: "Introduction to Algorithms",
      author: "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest & Clifford Stein",
      authors: ["Thomas H. Cormen", "Charles E. Leiserson", "Ronald L. Rivest", "Clifford Stein"],
      edition: "3rd edition",
      isbn: "978-0-262-03384-8",
      category: "CSE",
      subject: "Algorithms & data structures",
      shelf: "CSE-A1",
      copies: 6,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 1292,
      summary: "The standard reference for algorithm design and analysis: sorting, graphs, dynamic programming, NP-completeness and the mathematical tools behind them.",
      subjects: ["Algorithms", "Data structures", "Complexity"]
    }),
    book({
      key: "academic-computer-networks",
      id: "academic-computer-networks",
      title: "Computer Networks",
      author: "Andrew S. Tanenbaum & David J. Wetherall",
      authors: ["Andrew S. Tanenbaum", "David J. Wetherall"],
      edition: "5th edition",
      isbn: "978-0-13-212695-3",
      category: "CSE",
      subject: "Networking",
      shelf: "CSE-A2",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 960,
      summary: "A layered tour of networking from physical media and data-link protocols to routing, congestion control, security and the applications that sit on top.",
      subjects: ["Networking", "Protocols", "Internet"]
    }),
    book({
      key: "academic-operating-systems",
      id: "academic-operating-systems",
      title: "Operating Systems: Three Easy Pieces",
      author: "Remzi H. Arpaci-Dusseau & Andrea C. Arpaci-Dusseau",
      authors: ["Remzi H. Arpaci-Dusseau", "Andrea C. Arpaci-Dusseau"],
      edition: "1st edition",
      isbn: "978-1-985-08510-5",
      category: "CSE",
      subject: "Operating systems",
      shelf: "CSE-A3",
      copies: 5,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://pages.cs.wisc.edu/~remzi/OSTEP/",
      digitalLabel: "Read the free OSTEP chapters",
      pages: 714,
      summary: "An approachable, chapter-by-chapter introduction to virtualisation, concurrency and persistence, written around real systems rather than abstract definitions.",
      subjects: ["Operating systems", "Concurrency", "File systems"]
    }),
    book({
      key: "academic-database-system-concepts",
      id: "academic-database-system-concepts",
      title: "Database System Concepts",
      author: "Abraham Silberschatz, Henry F. Korth & S. Sudarshan",
      authors: ["Abraham Silberschatz", "Henry F. Korth", "S. Sudarshan"],
      edition: "6th edition",
      isbn: "978-0-07-352332-3",
      category: "CSE",
      subject: "Databases",
      shelf: "CSE-A4",
      copies: 2,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      referenceOnly: true,
      pages: 1376,
      summary: "Relational modelling, SQL, transactions, storage and query processing. The library keeps this edition for in-room reference because the print run is out of stock.",
      subjects: ["Databases", "SQL", "Transactions"]
    }),
    book({
      key: "academic-sicp",
      id: "academic-sicp",
      title: "Structure and Interpretation of Computer Programs",
      author: "Harold Abelson & Gerald Jay Sussman",
      authors: ["Harold Abelson", "Gerald Jay Sussman"],
      edition: "2nd edition",
      isbn: "978-0-262-51087-5",
      category: "CSE",
      subject: "Programming foundations",
      shelf: "CSE-A5",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://sicp.sourceacademy.org/",
      digitalLabel: "Read the free SICP text",
      pages: 657,
      summary: "A classic introduction to computation: abstraction, recursion, higher-order functions, interpreters and the design of programs that stay readable as they grow.",
      subjects: ["Programming", "Abstraction", "Interpreters"]
    }),
    book({
      key: "academic-computer-systems-programmers-perspective",
      id: "academic-computer-systems-programmers-perspective",
      title: "Computer Systems: A Programmer's Perspective",
      author: "Randal E. Bryant & David R. O'Hallaron",
      authors: ["Randal E. Bryant", "David R. O'Hallaron"],
      edition: "3rd edition",
      isbn: "978-0-13-409266-9",
      category: "CSE",
      subject: "Computer systems",
      shelf: "CSE-A6",
      copies: 5,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 1080,
      summary: "How programs actually run: machine-level code, processor architecture, memory hierarchy, linking, virtual memory, concurrency and performance measurement.",
      subjects: ["Computer architecture", "Memory", "Concurrency"]
    }),

    book({
      key: "academic-python-programming-aktu-2025-26-pyq",
      id: "academic-python-programming-aktu-2025-26-pyq",
      title: "Python Programming — 2025-26 Question Paper",
      author: "Examination Cell",
      authors: ["Examination Cell"],
      edition: "2025-26 paper",
      isbn: "Not assigned",
      category: "CSE",
      subject: "Python programming",
      shelf: "CSE-P1",
      copies: 4,
      loanDays: 7,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/python-programming-2025-26-question-paper.pdf",
      digitalLabel: "Read the 2025-26 Python paper",
      pages: 2,
      summary: "The complete 2025-26 B.Tech Semester III Python Programming theory paper, with both sections and the full question set for exam practice.",
      subjects: ["Python", "Programming", "Exam practice"]
    }),

    book({
      key: "academic-pps-unit-1-notes",
      id: "academic-pps-unit-1-notes",
      title: "Programming for Problem Solving — Unit 1 Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "BCS101 / BCS201 · Unit 1",
      isbn: "Not assigned",
      category: "CSE",
      subject: "Programming for problem solving",
      shelf: "CSE-P2",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/pps-unit-1-multi-atoms.pdf",
      digitalLabel: "Read the Unit 1 notes",
      pages: 23,
      summary: "Unit 1 of the BCS101/BCS201 Programming for Problem Solving syllabus, broken into 11 exam-style questions with answers and mapped PYQs.",
      subjects: ["C programming", "Problem solving", "Exam practice"]
    }),

    book({
      key: "academic-think-python",
      id: "academic-think-python",
      title: "Think Python: How to Think Like a Computer Scientist",
      author: "Allen B. Downey",
      authors: ["Allen B. Downey"],
      edition: "2nd edition",
      isbn: "978-1-4919-3936-9",
      category: "CSE",
      subject: "Python programming",
      shelf: "CSE-P4",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/think-python-2e.pdf",
      digitalLabel: "Read the free Think Python edition",
      pages: 244,
      summary: "A gentle, example-led introduction to programming with Python 3: variables, functions, conditionals, loops, data structures, object-oriented design and the debugging habits that make code understandable.",
      subjects: ["Python", "Programming", "Problem solving"]
    }),

    book({
      key: "academic-open-data-structures",
      id: "academic-open-data-structures",
      title: "Open Data Structures: An Introduction",
      author: "Pat Morin",
      authors: ["Pat Morin"],
      edition: "Python edition",
      isbn: "978-1-927356-26-3",
      category: "CSE",
      subject: "Data structures & algorithms",
      shelf: "CSE-P5",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/open-data-structures-python.pdf",
      digitalLabel: "Read the free Open Data Structures edition",
      pages: 326,
      summary: "Array-based lists, linked lists, hash tables, trees, heaps and graphs explained with clear invariants, running-time analysis and complete Python implementations.",
      subjects: ["Data structures", "Algorithms", "Python"]
    }),

    book({
      key: "academic-pro-git",
      id: "academic-pro-git",
      title: "Pro Git",
      author: "Scott Chacon & Ben Straub",
      authors: ["Scott Chacon", "Ben Straub"],
      edition: "2nd edition",
      isbn: "978-1-4842-0076-6",
      category: "CSE",
      subject: "Version control",
      shelf: "CSE-P6",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/pro-git.pdf",
      digitalLabel: "Read the free Pro Git edition",
      pages: 501,
      summary: "A complete working guide to Git: repositories, commits, branching, merging, remotes, rewriting history and the workflows teams use to collaborate without losing work.",
      subjects: ["Git", "Version control", "Collaboration"]
    }),

    book({
      key: "academic-think-java",
      id: "academic-think-java",
      title: "Think Java: How to Think Like a Computer Scientist",
      author: "Allen B. Downey & Chris Mayfield",
      authors: ["Allen B. Downey", "Chris Mayfield"],
      edition: "2nd edition · Open textbook",
      isbn: "978-1-492-07250-8",
      category: "CSE",
      subject: "Java programming",
      shelf: "CSE-P7",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/think-java-2e.pdf",
      digitalLabel: "Read the free Think Java text",
      pages: 372,
      summary: "A hands-on introduction to programming with Java: variables, methods, conditionals, loops, objects and arrays, with exercises that build a foundation for data structures.",
      subjects: ["Java", "Programming", "Objects"]
    }),

    book({
      key: "academic-computer-networks-systems-approach",
      id: "academic-computer-networks-systems-approach",
      title: "Computer Networks: A Systems Approach",
      author: "Larry L. Peterson & Bruce S. Davie",
      authors: ["Larry L. Peterson", "Bruce S. Davie"],
      edition: "6th edition · Open edition",
      isbn: "978-0-12-818200-0",
      category: "CSE",
      subject: "Networking",
      shelf: "CSE-A7",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://book.systemsapproach.org/",
      digitalLabel: "Read the free systems-approach edition",
      pages: 848,
      summary: "Networking from first principles: framing, routing, congestion control, network security and the design trade-offs that shape the Internet.",
      subjects: ["Networking", "Protocols", "Internet"]
    }),

    book({
      key: "academic-computer-security",
      id: "academic-computer-security",
      title: "Computer Security: Art and Science",
      author: "Matt Bishop",
      authors: ["Matt Bishop"],
      edition: "2nd edition",
      isbn: "978-0-321-71214-7",
      category: "Cyber Security",
      subject: "Security foundations",
      shelf: "CYS-B1",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 1440,
      summary: "A rigorous treatment of confidentiality, integrity, availability, access control, assurance and the policy questions that decide what 'secure' actually means.",
      subjects: ["Computer security", "Access control", "Security policy"]
    }),
    book({
      key: "academic-web-app-hackers-handbook",
      id: "academic-web-app-hackers-handbook",
      title: "The Web Application Hacker's Handbook",
      author: "Dafydd Stuttard & Marcus Pinto",
      authors: ["Dafydd Stuttard", "Marcus Pinto"],
      edition: "2nd edition",
      isbn: "978-1-118-02647-2",
      category: "Cyber Security",
      subject: "Application security",
      shelf: "CYS-B2",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 912,
      summary: "A practical methodology for testing web applications: authentication, session management, injection, access control and the habits of a disciplined attacker.",
      subjects: ["Web security", "Penetration testing", "OWASP"]
    }),
    book({
      key: "academic-modern-cryptography",
      id: "academic-modern-cryptography",
      title: "Introduction to Modern Cryptography",
      author: "Jonathan Katz & Yehuda Lindell",
      authors: ["Jonathan Katz", "Yehuda Lindell"],
      edition: "3rd edition",
      isbn: "978-0-8153-5536-9",
      category: "Cyber Security",
      subject: "Cryptography",
      shelf: "CYS-B3",
      copies: 5,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://joyofcryptography.com/pdf/book.pdf",
      digitalLabel: "Open the free Joy of Cryptography edition",
      pages: 648,
      summary: "Provable-security foundations for private-key and public-key encryption, message authentication, hashing and secure protocols, with carefully stated definitions.",
      subjects: ["Cryptography", "Provable security", "Protocols"]
    }),
    book({
      key: "academic-practical-malware-analysis",
      id: "academic-practical-malware-analysis",
      title: "Practical Malware Analysis",
      author: "Michael Sikorski & Andrew Honig",
      authors: ["Michael Sikorski", "Andrew Honig"],
      edition: "1st edition",
      isbn: "978-1-59327-290-6",
      category: "Cyber Security",
      subject: "Malware & forensics",
      shelf: "CYS-B4",
      copies: 2,
      loanDays: 7,
      finePerDay: 5,
      format: "physical",
      referenceOnly: true,
      pages: 800,
      summary: "Hands-on static and dynamic analysis of malicious software, from disassembly and debugging to anti-analysis tricks and unpacking.",
      subjects: ["Malware analysis", "Reverse engineering", "Forensics"]
    }),
    book({
      key: "academic-serious-cryptography",
      id: "academic-serious-cryptography",
      title: "Serious Cryptography",
      author: "Jean-Philippe Aumasson",
      authors: ["Jean-Philippe Aumasson"],
      edition: "2nd edition",
      isbn: "978-1-718-50184-7",
      category: "Cyber Security",
      subject: "Applied cryptography",
      shelf: "CYS-B5",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 312,
      summary: "A practical tour of modern cryptography: block and stream ciphers, hash functions, message authentication, key exchange, TLS and the mistakes that break real systems.",
      subjects: ["Cryptography", "TLS", "Key exchange"]
    }),
    book({
      key: "academic-tangled-web",
      id: "academic-tangled-web",
      title: "The Tangled Web",
      author: "Michal Zalewski",
      authors: ["Michal Zalewski"],
      edition: "1st edition",
      isbn: "978-1-59327-388-0",
      category: "Cyber Security",
      subject: "Web platform security",
      shelf: "CYS-B6",
      copies: 2,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      referenceOnly: true,
      pages: 320,
      summary: "A guide to the browser security model: origins, cookies, content isolation, scripting boundaries and the historical quirks that still shape web attacks.",
      subjects: ["Web security", "Browser model", "Same-origin policy"]
    }),

    book({
      key: "academic-cybok",
      id: "academic-cybok",
      title: "The Cyber Security Body of Knowledge (CyBOK)",
      author: "Awais Rashid, Howard Chivers, George Danezis, Emil Lupu & Andrew Martin (eds.)",
      authors: ["Awais Rashid", "Howard Chivers", "George Danezis", "Emil Lupu", "Andrew Martin"],
      edition: "Version 1.0 · 2019",
      isbn: "Not assigned",
      category: "Cyber Security",
      subject: "Cyber security",
      shelf: "CYS-B7",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://www.cybok.org/",
      digitalLabel: "Read the free CyBOK body of knowledge",
      pages: 854,
      summary: "Nineteen knowledge areas spanning risk, law, cryptography, software, network, hardware and cyber-physical security, with a shared vocabulary for the field.",
      subjects: ["Cyber security", "Risk", "Cryptography"]
    }),

    book({
      key: "academic-nist-sp-800-53r5",
      id: "academic-nist-sp-800-53r5",
      title: "Security and Privacy Controls for Information Systems and Organizations",
      author: "National Institute of Standards and Technology (NIST)",
      authors: ["National Institute of Standards and Technology"],
      edition: "NIST SP 800-53 Rev. 5",
      isbn: "Not assigned",
      category: "Cyber Security",
      subject: "Security controls",
      shelf: "CYS-S7",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/nist-sp-800-53r5.pdf",
      digitalLabel: "Read the NIST controls catalogue",
      pages: 492,
      summary: "The control catalogue behind many enterprise and government security programmes, organized into families with baselines, enhancements and privacy controls.",
      subjects: ["Security controls", "Risk management", "Compliance"]
    }),

    book({
      key: "academic-foundations-data-science",
      id: "academic-foundations-data-science",
      title: "Foundations of Data Science",
      author: "Avrim Blum, John Hopcroft & Ravindran Kannan",
      authors: ["Avrim Blum", "John Hopcroft", "Ravindran Kannan"],
      edition: "1st edition",
      isbn: "978-1-108-47965-2",
      category: "Data Science",
      subject: "Data science foundations",
      shelf: "DS-C1",
      copies: 6,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://www.cs.cornell.edu/jeh/book.pdf",
      digitalLabel: "Open the free Cornell edition (PDF)",
      pages: 424,
      summary: "The mathematical core of data science: high-dimensional geometry, random walks, matrix methods, clustering and the guarantees behind learning algorithms.",
      subjects: ["Data science", "Linear algebra", "Clustering"]
    }),
    book({
      key: "academic-python-data-analysis",
      id: "academic-python-data-analysis",
      title: "Python for Data Analysis",
      author: "Wes McKinney",
      authors: ["Wes McKinney"],
      edition: "3rd edition",
      isbn: "978-1-098-10403-0",
      category: "Data Science",
      subject: "Data analysis with Python",
      shelf: "DS-C2",
      copies: 5,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://wesmckinney.com/book/",
      digitalLabel: "Read the free online edition",
      pages: 579,
      summary: "A working guide to pandas, NumPy and the data-wrangling habits that turn messy tables into analysable datasets.",
      subjects: ["Python", "pandas", "Data wrangling"]
    }),
    book({
      key: "academic-elements-statistical-learning",
      id: "academic-elements-statistical-learning",
      title: "The Elements of Statistical Learning",
      author: "Trevor Hastie, Robert Tibshirani & Jerome Friedman",
      authors: ["Trevor Hastie", "Robert Tibshirani", "Jerome Friedman"],
      edition: "2nd edition",
      isbn: "978-0-387-84857-0",
      category: "Data Science",
      subject: "Statistical learning",
      shelf: "DS-C3",
      copies: 3,
      loanDays: 21,
      finePerDay: 5,
      format: "physical",
      pages: 745,
      summary: "A broad statistical account of supervised and unsupervised learning, with the bias-variance trade-off, regularisation and model assessment treated in depth.",
      subjects: ["Statistical learning", "Regression", "Classification"]
    }),
    book({
      key: "academic-data-science-from-scratch",
      id: "academic-data-science-from-scratch",
      title: "Data Science from Scratch",
      author: "Joel Grus",
      authors: ["Joel Grus"],
      edition: "2nd edition",
      isbn: "978-1-492-04213-9",
      category: "Data Science",
      subject: "Practical data science",
      shelf: "DS-C4",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 406,
      summary: "Build the standard data-science toolkit from first principles in Python: statistics, probability, linear algebra, visualisation and a first machine-learning model.",
      subjects: ["Python", "Statistics", "Machine learning"]
    }),
    book({
      key: "academic-r-for-data-science",
      id: "academic-r-for-data-science",
      title: "R for Data Science",
      author: "Hadley Wickham, Mine Çetinkaya-Rundel & Garrett Grolemund",
      authors: ["Hadley Wickham", "Mine Çetinkaya-Rundel", "Garrett Grolemund"],
      edition: "2nd edition",
      isbn: "978-1-492-09740-2",
      category: "Data Science",
      subject: "Data analysis with R",
      shelf: "DS-C5",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://r4ds.hadley.nz/",
      digitalLabel: "Read the free online edition",
      pages: 582,
      summary: "A practical workflow for importing, tidying, transforming and visualising data in R, built around reproducible analysis and clear communication.",
      subjects: ["R", "Tidy data", "Visualisation"]
    }),
    book({
      key: "academic-doing-data-science",
      id: "academic-doing-data-science",
      title: "Doing Data Science",
      author: "Cathy O'Neil & Rachel Schutt",
      authors: ["Cathy O'Neil", "Rachel Schutt"],
      edition: "1st edition",
      isbn: "978-1-449-35865-5",
      category: "Data Science",
      subject: "Data science practice",
      shelf: "DS-C6",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 406,
      summary: "A case-study view of the data-science process: framing questions, cleaning data, building models, communicating uncertainty and judging whether an answer is useful.",
      subjects: ["Data science", "Case studies", "Modelling"]
    }),

    book({
      key: "academic-artificial-intelligence",
      id: "academic-artificial-intelligence",
      title: "Artificial Intelligence: A Modern Approach",
      author: "Stuart Russell & Peter Norvig",
      authors: ["Stuart Russell", "Peter Norvig"],
      edition: "3rd edition",
      isbn: "978-0-13-604259-4",
      category: "AI",
      subject: "Artificial intelligence",
      shelf: "AI-D1",
      copies: 6,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 1152,
      summary: "The broad survey of intelligent agents: search, planning, knowledge representation, probabilistic reasoning, learning and the ethics of autonomous systems.",
      subjects: ["Artificial intelligence", "Search", "Planning"]
    }),
    book({
      key: "academic-ai-foundations-agents",
      id: "academic-ai-foundations-agents",
      title: "Artificial Intelligence: Foundations of Computational Agents",
      author: "David L. Poole & Alan K. Mackworth",
      authors: ["David L. Poole", "Alan K. Mackworth"],
      edition: "2nd edition",
      isbn: "978-1-107-19471-1",
      category: "AI",
      subject: "Intelligent agents",
      shelf: "AI-D2",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://artint.info/3e/html/ArtInt3e.html",
      digitalLabel: "Read the free online edition",
      pages: 662,
      summary: "A principled agent-centred introduction to representation, inference, planning and learning, with the web edition kept current by its authors.",
      subjects: ["Artificial intelligence", "Agents", "Reasoning"]
    }),
    book({
      key: "academic-knowledge-representation",
      id: "academic-knowledge-representation",
      title: "Knowledge Representation and Reasoning",
      author: "Ronald J. Brachman & Hector J. Levesque",
      authors: ["Ronald J. Brachman", "Hector J. Levesque"],
      edition: "1st edition",
      isbn: "978-1-55860-932-7",
      category: "AI",
      subject: "Knowledge representation",
      shelf: "AI-D3",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 381,
      summary: "The logical and representational foundations of AI: what it means to know something, how to write it down, and how a machine can reason with it.",
      subjects: ["Knowledge representation", "Logic", "Ontologies"]
    }),
    book({
      key: "academic-multiagent-systems",
      id: "academic-multiagent-systems",
      title: "Multiagent Systems",
      author: "Gerhard Weiss",
      authors: ["Gerhard Weiss"],
      edition: "2nd edition",
      isbn: "978-0-262-52358-5",
      category: "AI",
      subject: "Multiagent systems",
      shelf: "AI-D4",
      copies: 2,
      loanDays: 21,
      finePerDay: 5,
      format: "physical",
      referenceOnly: true,
      pages: 920,
      summary: "Coordination, negotiation, mechanism design and collective decision-making when intelligent systems share an environment.",
      subjects: ["Multiagent systems", "Game theory", "Coordination"]
    }),
    book({
      key: "academic-reinforcement-learning",
      id: "academic-reinforcement-learning",
      title: "Reinforcement Learning: An Introduction",
      author: "Richard S. Sutton & Andrew G. Barto",
      authors: ["Richard S. Sutton", "Andrew G. Barto"],
      edition: "2nd edition",
      isbn: "978-0-262-03924-6",
      category: "AI",
      subject: "Reinforcement learning",
      shelf: "AI-D5",
      copies: 5,
      loanDays: 21,
      finePerDay: 5,
      format: "physical",
      pages: 552,
      summary: "The foundational text on learning from interaction: bandits, Markov decision processes, temporal-difference learning, function approximation and policy gradients.",
      subjects: ["Reinforcement learning", "MDPs", "Policy gradients"]
    }),
    book({
      key: "academic-planning-algorithms",
      id: "academic-planning-algorithms",
      title: "Planning Algorithms",
      author: "Steven M. LaValle",
      authors: ["Steven M. LaValle"],
      edition: "1st edition",
      isbn: "978-0-521-86205-9",
      category: "AI",
      subject: "Planning & robotics",
      shelf: "AI-D6",
      copies: 2,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://lavalle.pl/planning/book.pdf",
      digitalLabel: "Open the free Planning Algorithms PDF",
      pages: 826,
      summary: "A unified treatment of planning under uncertainty, from discrete search and motion planning to decision processes and multi-robot coordination.",
      subjects: ["Planning", "Robotics", "Decision processes"]
    }),

    book({
      key: "academic-mathematics-machine-learning",
      id: "academic-mathematics-machine-learning",
      title: "Mathematics for Machine Learning",
      author: "Marc Peter Deisenroth, A. Aldo Faisal & Cheng Soon Ong",
      authors: ["Marc Peter Deisenroth", "A. Aldo Faisal", "Cheng Soon Ong"],
      edition: "1st edition",
      isbn: "978-1-108-47004-9",
      category: "ML",
      subject: "Mathematical foundations",
      shelf: "ML-E1",
      copies: 6,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://mml-book.github.io/book/mml-book.pdf",
      digitalLabel: "Open the free MML book (PDF)",
      pages: 398,
      summary: "The linear algebra, analytic geometry, matrix decompositions, probability and optimisation a machine-learning reader needs before the models make sense.",
      subjects: ["Linear algebra", "Probability", "Optimisation"]
    }),
    book({
      key: "academic-pattern-recognition-ml",
      id: "academic-pattern-recognition-ml",
      title: "Pattern Recognition and Machine Learning",
      author: "Christopher M. Bishop",
      authors: ["Christopher M. Bishop"],
      edition: "1st edition",
      isbn: "978-0-387-31073-2",
      category: "ML",
      subject: "Pattern recognition",
      shelf: "ML-E2",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 738,
      summary: "A Bayesian treatment of pattern recognition: probability distributions, regression, classification, graphical models and approximate inference.",
      subjects: ["Pattern recognition", "Bayesian methods", "Graphical models"]
    }),
    book({
      key: "academic-deep-learning",
      id: "academic-deep-learning",
      title: "Deep Learning",
      author: "Ian Goodfellow, Yoshua Bengio & Aaron Courville",
      authors: ["Ian Goodfellow", "Yoshua Bengio", "Aaron Courville"],
      edition: "1st edition",
      isbn: "978-0-262-03561-3",
      category: "ML",
      subject: "Deep learning",
      shelf: "ML-E3",
      copies: 5,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://www.deeplearningbook.org/",
      digitalLabel: "Read the free online edition",
      pages: 800,
      summary: "The conceptual and mathematical foundations of deep networks: backpropagation, regularisation, optimisation, convolutional and recurrent architectures.",
      subjects: ["Deep learning", "Neural networks", "Representation learning"]
    }),
    book({
      key: "academic-hands-on-ml",
      id: "academic-hands-on-ml",
      title: "Hands-On Machine Learning",
      author: "Aurélien Géron",
      authors: ["Aurélien Géron"],
      edition: "2nd edition",
      isbn: "978-1-492-03264-9",
      category: "ML",
      subject: "Applied machine learning",
      shelf: "ML-E4",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 856,
      summary: "A project-led path from regression and decision trees to deep networks with Scikit-Learn, Keras and TensorFlow.",
      subjects: ["Scikit-Learn", "TensorFlow", "Projects"]
    }),
    book({
      key: "academic-probabilistic-machine-learning",
      id: "academic-probabilistic-machine-learning",
      title: "Probabilistic Machine Learning: An Introduction",
      author: "Kevin P. Murphy",
      authors: ["Kevin P. Murphy"],
      edition: "1st edition",
      isbn: "978-0-262-04630-5",
      category: "ML",
      subject: "Probabilistic modelling",
      shelf: "ML-E5",
      copies: 3,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://probml.github.io/pml-book/book1.html",
      digitalLabel: "Read the free online edition",
      pages: 826,
      summary: "A modern probabilistic approach to machine learning: Bayesian inference, regression, classification, graphical models, latent-variable models and deep learning.",
      subjects: ["Probabilistic ML", "Bayesian inference", "Latent variables"]
    }),
    book({
      key: "academic-gaussian-processes",
      id: "academic-gaussian-processes",
      title: "Gaussian Processes for Machine Learning",
      author: "Carl Edward Rasmussen & Christopher K. I. Williams",
      authors: ["Carl Edward Rasmussen", "Christopher K. I. Williams"],
      edition: "1st edition",
      isbn: "978-0-262-18253-9",
      category: "ML",
      subject: "Gaussian processes",
      shelf: "ML-E6",
      copies: 2,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://gaussianprocess.org/gpml/",
      digitalLabel: "Read the free GPML chapters",
      pages: 266,
      summary: "A rigorous introduction to Gaussian-process regression and classification, covariance design, model selection and approximation for large datasets.",
      subjects: ["Gaussian processes", "Kernel methods", "Bayesian models"]
    }),

    book({
      key: "academic-internet-of-things",
      id: "academic-internet-of-things",
      title: "Internet of Things: Architecture and Design Principles",
      author: "Raj Kamal",
      authors: ["Raj Kamal"],
      edition: "1st edition",
      isbn: "978-93-5268-543-8",
      category: "IoT",
      subject: "IoT architecture",
      shelf: "IOT-F1",
      copies: 5,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 560,
      summary: "A systems view of IoT: sensing, embedded controllers, gateways, wireless protocols, cloud services and the design principles that connect them.",
      subjects: ["IoT", "Embedded systems", "Architecture"]
    }),
    book({
      key: "academic-designing-iot",
      id: "academic-designing-iot",
      title: "Designing the Internet of Things",
      author: "Adrian McEwen & Hakim Cassimally",
      authors: ["Adrian McEwen", "Hakim Cassimally"],
      edition: "1st edition",
      isbn: "978-1-118-43990-6",
      category: "IoT",
      subject: "IoT product design",
      shelf: "IOT-F2",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 336,
      summary: "A designer's guide to connected products: prototyping, sensors, network choices, privacy and the experience of living with an always-on device.",
      subjects: ["IoT", "Product design", "Prototyping"]
    }),
    book({
      key: "academic-getting-started-arduino",
      id: "academic-getting-started-arduino",
      title: "Getting Started with Arduino",
      author: "Massimo Banzi & Michael Shiloh",
      authors: ["Massimo Banzi", "Michael Shiloh"],
      edition: "3rd edition",
      isbn: "978-1-449-36433-8",
      category: "IoT",
      subject: "Microcontrollers",
      shelf: "IOT-F3",
      copies: 6,
      loanDays: 7,
      finePerDay: 5,
      format: "physical",
      pages: 262,
      summary: "A short, practical introduction to the Arduino board, sketches, inputs and outputs for readers building their first physical computing project.",
      subjects: ["Arduino", "Microcontrollers", "Sensors"]
    }),
    book({
      key: "academic-iot-edge-architects",
      id: "academic-iot-edge-architects",
      title: "IoT and Edge Computing for Architects",
      author: "Perry Lea",
      authors: ["Perry Lea"],
      edition: "2nd edition",
      isbn: "978-1-83921-406-8",
      category: "IoT",
      subject: "Edge computing",
      shelf: "IOT-F4",
      copies: 2,
      loanDays: 21,
      finePerDay: 5,
      format: "physical",
      referenceOnly: true,
      pages: 632,
      summary: "Architecture patterns for moving computation close to sensors: edge gateways, constrained networks, security boundaries and lifecycle management.",
      subjects: ["Edge computing", "IoT", "Systems architecture"]
    }),
    book({
      key: "academic-programming-raspberry-pi",
      id: "academic-programming-raspberry-pi",
      title: "Programming the Raspberry Pi",
      author: "Simon Monk",
      authors: ["Simon Monk"],
      edition: "3rd edition",
      isbn: "978-1-260-42510-2",
      category: "IoT",
      subject: "Single-board computing",
      shelf: "IOT-F5",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 192,
      summary: "A hands-on start with the Raspberry Pi: Python, GPIO, sensors, cameras and small connected projects that bridge software and the physical world.",
      subjects: ["Raspberry Pi", "Python", "GPIO"]
    }),
    book({
      key: "academic-iot-fundamentals",
      id: "academic-iot-fundamentals",
      title: "IoT Fundamentals",
      author: "David Hanes, Gonzalo Salgueiro, Patrick Grossetete, Rob Barton & Jerome Henry",
      authors: ["David Hanes", "Gonzalo Salgueiro", "Patrick Grossetete", "Rob Barton", "Jerome Henry"],
      edition: "1st edition",
      isbn: "978-1-58714-456-1",
      category: "IoT",
      subject: "Connected systems",
      shelf: "IOT-F6",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "physical",
      pages: 576,
      summary: "An end-to-end view of IoT systems: sensors and actuators, network stacks, fog and cloud services, security and the operational side of running connected deployments.",
      subjects: ["IoT", "Networking", "Cloud"]
    }),

    book({
      key: "academic-enabling-things-to-talk",
      id: "academic-enabling-things-to-talk",
      title: "Enabling Things to Talk",
      author: "Alessandro Bassi, Martin Bauer, Martin Fiedler, Thorsten Kramp, Rob van Kranenburg, Sebastian Lange & Stefan Meissner (eds.)",
      authors: ["Alessandro Bassi", "Martin Bauer", "Martin Fiedler", "Thorsten Kramp", "Rob van Kranenburg", "Sebastian Lange", "Stefan Meissner"],
      edition: "Springer · Open access",
      isbn: "978-3-642-40403-0",
      category: "IoT",
      subject: "IoT architecture",
      shelf: "IOT-F7",
      copies: 3,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/enabling-things-to-talk.pdf",
      digitalLabel: "Read the open-access IoT architecture book",
      pages: 352,
      summary: "An open-access guide to the IoT Architectural Reference Model, showing how requirements, reference models and concrete deployments fit together.",
      subjects: ["IoT architecture", "Reference models", "Interoperability"]
    }),

    book({
      key: "academic-raspberry-pi-beginners-guide",
      id: "academic-raspberry-pi-beginners-guide",
      title: "The Official Raspberry Pi Beginner's Guide",
      author: "Gareth Halfacree",
      authors: ["Gareth Halfacree"],
      edition: "5th edition · Raspberry Pi Press",
      isbn: "978-1-912047-26-0",
      category: "IoT",
      subject: "Raspberry Pi & physical computing",
      shelf: "IOT-F8",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://magpi.raspberrypi.com/books/beginners-guide-5th-ed-buy-now",
      digitalLabel: "Read the free Raspberry Pi guide",
      pages: 288,
      summary: "Set up a Raspberry Pi, learn Raspberry Pi OS, program with Scratch and Python, and work with GPIO, electronics and the Pi Pico.",
      subjects: ["Raspberry Pi", "Python", "GPIO"]
    }),

    book({
      key: "academic-applied-mathematics-calculus",
      id: "academic-applied-mathematics-calculus",
      title: "Applied Mathematics I — Calculus",
      author: "First-Year Mathematics",
      authors: ["First-Year Mathematics"],
      edition: "B.Tech First Year · Semester I",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Differential calculus",
      shelf: "MATH-C1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/applied-mathematics-calculus.pdf",
      digitalLabel: "Read the calculus ebook",
      pages: 115,
      summary: "Applied Mathematics I calculus for first-year B.Tech: limits and continuity for two variables, partial derivatives, Jacobians, maxima and minima, and Lagrange multipliers.",
      subjects: ["Calculus", "Partial derivatives"]
    }),

    book({
      key: "academic-applied-mathematics-vector-calculus",
      id: "academic-applied-mathematics-vector-calculus",
      title: "Applied Mathematics I — Vector Calculus",
      author: "First-Year Mathematics",
      authors: ["First-Year Mathematics"],
      edition: "B.Tech First Year · Semester I",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Vector calculus",
      shelf: "MATH-V1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/applied-mathematics-vector-calculus.pdf",
      digitalLabel: "Read the vector calculus ebook",
      pages: 67,
      summary: "The vector calculus unit of Applied Mathematics I: gradient, directional derivatives, divergence and curl, vector integration, and the Stokes and Gauss divergence theorems.",
      subjects: ["Vector calculus", "Gradient", "Stokes theorem"]
    }),

    book({
      key: "academic-linear-algebra-done-right",
      id: "academic-linear-algebra-done-right",
      title: "Linear Algebra Done Right",
      author: "Sheldon Axler",
      authors: ["Sheldon Axler"],
      edition: "4th edition · Open access",
      isbn: "978-3-031-41026-0",
      category: "Mathematics",
      subject: "Linear algebra",
      shelf: "MATH-L1",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/linear-algebra-done-right.pdf",
      digitalLabel: "Read the open-access Linear Algebra edition",
      pages: 404,
      summary: "Vector spaces, linear maps, eigenvalues, inner products and operators developed without a determinant-first detour, with careful proofs and a large set of exercises.",
      subjects: ["Linear algebra", "Vector spaces", "Eigenvalues"]
    }),

    book({
      key: "academic-mathematics-for-computer-science",
      id: "academic-mathematics-for-computer-science",
      title: "Mathematics for Computer Science",
      author: "Eric Lehman, F. Thomson Leighton & Albert R. Meyer",
      authors: ["Eric Lehman", "F. Thomson Leighton", "Albert R. Meyer"],
      edition: "MIT 6.042J · 2018 edition",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Discrete mathematics",
      shelf: "MATH-D1",
      copies: 3,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/mathematics-for-computer-science.pdf",
      digitalLabel: "Read the free MIT mathematics text",
      pages: 1048,
      summary: "Proofs, induction, number theory, graph theory, counting, probability and recurrences, written for computer-science students who need the mathematics behind algorithms and systems.",
      subjects: ["Discrete mathematics", "Proofs", "Probability", "Graph theory"]
    }),

    book({
      key: "academic-linear-algebra-cherney",
      id: "academic-linear-algebra-cherney",
      title: "Linear Algebra",
      author: "David Cherney, Tom Denton, Rohit Thomas & Andrew Waldron",
      authors: ["David Cherney", "Tom Denton", "Rohit Thomas", "Andrew Waldron"],
      edition: "Open textbook",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Linear algebra",
      shelf: "MATH-L2",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/linear-algebra-cherney.pdf",
      digitalLabel: "Read the free linear algebra text",
      pages: 436,
      summary: "A compact open linear algebra text covering vector spaces, linear transformations, determinants, eigenvalues and inner products with worked examples.",
      subjects: ["Linear algebra", "Vector spaces", "Eigenvalues"]
    }),

    book({
      key: "academic-precalculus-stitz-zeager",
      id: "academic-precalculus-stitz-zeager",
      title: "Precalculus",
      author: "Carl Stitz & Jeff Zeager",
      authors: ["Carl Stitz", "Jeff Zeager"],
      edition: "Open textbook",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Precalculus",
      shelf: "MATH-P2",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/precalculus-stitz-zeager.pdf",
      digitalLabel: "Read the free precalculus text",
      pages: 1094,
      summary: "Functions, polynomials, rational functions, exponentials, logarithms, trigonometry and systems, written for students preparing for calculus.",
      subjects: ["Functions", "Trigonometry", "Algebra"]
    }),

    book({
      key: "academic-engineering-physics-aktu-2025-26-pyq",
      id: "academic-engineering-physics-aktu-2025-26-pyq",
      title: "Engineering Physics — 2025-26 Question Paper",
      author: "Examination Cell",
      authors: ["Examination Cell"],
      edition: "2025-26 paper · BAS201",
      isbn: "Not assigned",
      category: "Physics",
      subject: "Engineering physics",
      shelf: "PHY-P1",
      copies: 3,
      loanDays: 7,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/engineering-physics-2025-26-question-paper.pdf",
      digitalLabel: "Read the 2025-26 Physics paper",
      pages: 2,
      summary: "The 2025-26 B.Tech Semester II Engineering Physics theory paper (BAS201), covering quantum mechanics, optics, fibre optics, superconductivity and nanomaterials.",
      subjects: ["Engineering physics", "Quantum mechanics", "Optics"]
    }),

    book({
      key: "academic-engineering-chemistry-aktu-notes",
      id: "academic-engineering-chemistry-aktu-notes",
      title: "Engineering Chemistry — First-Year Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "RAS 102/202 · B.Tech First Year",
      isbn: "Not assigned",
      category: "Chemistry",
      subject: "Engineering chemistry",
      shelf: "CHEM-C1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/engineering-chemistry-notes.pdf",
      digitalLabel: "Read the chemistry notes",
      pages: 118,
      summary: "Engineering Chemistry first-year notes: molecular orbital theory, polymers and organometallics, electrochemistry, water treatment, fuels and spectral techniques.",
      subjects: ["Chemistry", "Electrochemistry", "Polymers"]
    }),

    book({
      key: "academic-chemistry-2e",
      id: "academic-chemistry-2e",
      title: "Chemistry 2e",
      author: "Paul Flowers, Klaus Theopold, Richard Langley & William R. Robinson",
      authors: ["Paul Flowers", "Klaus Theopold", "Richard Langley", "William R. Robinson"],
      edition: "OpenStax · 2nd edition",
      isbn: "978-1-947172-61-6",
      category: "Chemistry",
      subject: "General chemistry",
      shelf: "CHEM-C2",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://openstax.org/details/books/chemistry-2e",
      digitalLabel: "Read the free OpenStax chemistry",
      pages: 1329,
      summary: "Atoms, molecules, stoichiometry, thermochemistry, bonding, equilibrium, kinetics, electrochemistry and nuclear chemistry for two-semester courses.",
      subjects: ["General chemistry", "Stoichiometry", "Equilibrium"]
    }),

    book({
      key: "academic-basic-electrical-engineering-2023-24",
      id: "academic-basic-electrical-engineering-2023-24",
      title: "Basic Electrical Engineering — 2023-24 Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "2023-24 · B.Tech First Year",
      isbn: "Not assigned",
      category: "Electrical Engineering",
      subject: "Basic electrical engineering",
      shelf: "EEE-C1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/basic-electrical-engineering-2023-24-notes.pdf",
      digitalLabel: "Read the electrical engineering notes",
      pages: 112,
      summary: "Basic Electrical Engineering for first-year B.Tech: DC circuits, network theorems, AC fundamentals, transformers, machines and measurement.",
      subjects: ["Electrical engineering", "Circuit analysis", "Machines"]
    }),

    book({
      key: "academic-electric-circuits-dc",
      id: "academic-electric-circuits-dc",
      title: "Electric Circuits, Volume I: Direct Current",
      author: "Tony R. Kuphaldt",
      authors: ["Tony R. Kuphaldt"],
      edition: "Volume I · Direct current",
      isbn: "Not assigned",
      category: "Electrical Engineering",
      subject: "DC circuit analysis",
      shelf: "EEE-C2",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/electric-circuits-dc.pdf",
      digitalLabel: "Read the free DC circuits volume",
      pages: 557,
      summary: "A practical first volume on direct-current circuits: voltage, current, resistance, Ohm's law, series and parallel networks, meters, batteries, magnetism and DC network analysis.",
      subjects: ["Circuit analysis", "Direct current", "Electrical engineering"]
    }),

    book({
      key: "academic-electric-circuits-ac",
      id: "academic-electric-circuits-ac",
      title: "Electric Circuits, Volume II: Alternating Current",
      author: "Tony R. Kuphaldt",
      authors: ["Tony R. Kuphaldt"],
      edition: "Volume II · Alternating current",
      isbn: "Not assigned",
      category: "Electrical Engineering",
      subject: "AC circuit analysis",
      shelf: "EEE-C3",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/electric-circuits-ac.pdf",
      digitalLabel: "Read the free AC circuits volume",
      pages: 574,
      summary: "Sinusoidal signals, reactance, impedance, resonance, transformers, filters and polyphase AC circuits with practical lab-oriented explanations.",
      subjects: ["AC circuits", "Impedance", "Transformers"]
    }),

    book({
      key: "academic-electronics-engineering-2023-24",
      id: "academic-electronics-engineering-2023-24",
      title: "Electronics Engineering — 2023-24 Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "BEC101 / BEC201 · 2023-24",
      isbn: "Not assigned",
      category: "Electronics",
      subject: "Fundamentals of electronics engineering",
      shelf: "ECE-C1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/electronics-engineering-2023-24-notes.pdf",
      digitalLabel: "Read the electronics notes",
      pages: 84,
      summary: "Fundamentals of Electronics Engineering for BEC101/BEC201: semiconductor diodes, BJT and FET, operational amplifiers, digital electronics and communication fundamentals.",
      subjects: ["Electronics", "Semiconductor devices", "Digital electronics"]
    }),

    book({
      key: "academic-electric-circuits-semiconductors",
      id: "academic-electric-circuits-semiconductors",
      title: "Electric Circuits, Volume III: Semiconductors",
      author: "Tony R. Kuphaldt",
      authors: ["Tony R. Kuphaldt"],
      edition: "Volume III · Semiconductors",
      isbn: "Not assigned",
      category: "Electronics",
      subject: "Semiconductor devices",
      shelf: "ECE-C2",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/electric-circuits-semiconductors.pdf",
      digitalLabel: "Read the free semiconductors volume",
      pages: 535,
      summary: "Diodes, bipolar transistors, junction field-effect transistors, amplifiers, oscillators and power circuits, explained from device behaviour upward.",
      subjects: ["Semiconductors", "Transistors", "Amplifiers"]
    }),

    book({
      key: "academic-electric-circuits-digital",
      id: "academic-electric-circuits-digital",
      title: "Electric Circuits, Volume IV: Digital",
      author: "Tony R. Kuphaldt",
      authors: ["Tony R. Kuphaldt"],
      edition: "Volume IV · Digital",
      isbn: "Not assigned",
      category: "Electronics",
      subject: "Digital electronics",
      shelf: "ECE-C3",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/electric-circuits-digital.pdf",
      digitalLabel: "Read the free digital circuits volume",
      pages: 516,
      summary: "Logic gates, Boolean algebra, combinational and sequential circuits, counters, shift registers and digital memory.",
      subjects: ["Digital logic", "Boolean algebra", "Sequential circuits"]
    }),

    book({
      key: "academic-engineering-physics-complete-notes",
      id: "academic-engineering-physics-complete-notes",
      title: "Engineering Physics — Complete Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "KAS 101/201 · B.Tech First Year",
      isbn: "Not assigned",
      category: "Physics",
      subject: "Engineering physics",
      shelf: "PHY-C1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/engineering-physics-complete-notes.pdf",
      digitalLabel: "Read the physics notes",
      pages: 104,
      summary: "Complete Engineering Physics notes: relativistic mechanics, electromagnetic field theory, quantum mechanics, wave optics, fibre optics and lasers.",
      subjects: ["Engineering physics", "Quantum mechanics", "Optics", "Lasers"]
    }),

    book({
      key: "academic-university-physics-volume-1",
      id: "academic-university-physics-volume-1",
      title: "University Physics Volume 1",
      author: "Samuel J. Ling, Jeff Sanny & William Moebs",
      authors: ["Samuel J. Ling", "Jeff Sanny", "William Moebs"],
      edition: "OpenStax · 1st edition",
      isbn: "978-1-938168-27-7",
      category: "Physics",
      subject: "Mechanics & waves",
      shelf: "PHY-U1",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://openstax.org/details/books/university-physics-volume-1",
      digitalLabel: "Read the free OpenStax volume",
      pages: 996,
      summary: "Calculus-based mechanics, sound, oscillations and waves, with worked examples, figures and end-of-chapter problems.",
      subjects: ["Mechanics", "Waves", "Oscillations"]
    }),

    book({
      key: "academic-college-physics-2e",
      id: "academic-college-physics-2e",
      title: "College Physics 2e",
      author: "Paul Peter Urone & Roger Hinrichs",
      authors: ["Paul Peter Urone", "Roger Hinrichs"],
      edition: "OpenStax · 2nd edition",
      isbn: "978-1-947172-31-9",
      category: "Physics",
      subject: "Introductory physics",
      shelf: "PHY-C2",
      copies: 4,
      loanDays: 21,
      finePerDay: 5,
      format: "both",
      digitalUrl: "https://openstax.org/details/books/college-physics-2e",
      digitalLabel: "Read the free OpenStax edition",
      pages: 1695,
      summary: "Algebra-based physics for first-year students: kinematics, forces, energy, waves, electricity, magnetism, optics and modern physics.",
      subjects: ["Mechanics", "Electricity", "Optics"]
    }),

    book({
      key: "academic-engineering-mathematics-1-notes",
      id: "academic-engineering-mathematics-1-notes",
      title: "Engineering Mathematics I — Notes",
      author: "First-Year Mathematics",
      authors: ["First-Year Mathematics"],
      edition: "B.Tech First Year · Semester I",
      isbn: "Not assigned",
      category: "Mathematics",
      subject: "Engineering mathematics",
      shelf: "MATH-F1",
      copies: 3,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/engineering-mathematics-1-notes.pdf",
      digitalLabel: "Read the mathematics notes",
      pages: 112,
      summary: "First-year Engineering Mathematics I: differential calculus, multiple integrals, vector calculus, matrices and ordinary differential equations, with worked questions.",
      subjects: ["Engineering mathematics", "Calculus", "Matrices"]
    }),

    book({
      key: "academic-pps-complete-notes",
      id: "academic-pps-complete-notes",
      title: "Programming for Problem Solving — Complete Notes",
      author: "First-Year Course Notes",
      authors: ["First-Year Course Notes"],
      edition: "BCS101 / BCS201 · B.Tech First Year",
      isbn: "Not assigned",
      category: "CSE",
      subject: "Programming for problem solving",
      shelf: "CSE-P3",
      copies: 4,
      loanDays: 14,
      finePerDay: 5,
      format: "both",
      digitalUrl: "assets/academic/books/programming-problem-solving-complete-notes.pdf",
      digitalLabel: "Read the complete PPS notes",
      pages: 112,
      summary: "The full Programming for Problem Solving course in one volume: C fundamentals, control flow, arrays, strings, functions, pointers, structures and file handling.",
      subjects: ["C programming", "Problem solving", "Algorithms"]
    })
  ];

  const normalize = (value) => String(value ?? "").trim().replace(/\s+/g, " ");

  const startOfDay = (value) => {
    const date = value instanceof Date ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    date.setHours(0, 0, 0, 0);
    return date;
  };

  const addDays = (value, days) => {
    const date = value instanceof Date ? new Date(value) : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    date.setDate(date.getDate() + days);
    return date;
  };

  const isoDate = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };

  const matchesQuery = (record, query) => {
    const needle = normalize(query).toLowerCase();
    if (!needle) return true;
    return [
      record.title,
      record.author,
      record.edition,
      record.isbn,
      record.category,
      record.subject,
      record.shelf,
      record.summary,
      ...(record.subjects || [])
    ].join(" ").toLowerCase().includes(needle);
  };

  const loanFine = (loan, profile = DEFAULT_PROFILE, now = new Date()) => {
    if (!loan || !loan.dueAt) return { overdueDays: 0, fine: 0 };
    const due = startOfDay(loan.dueAt);
    const end = startOfDay(loan.returnedAt || now);
    if (!due || !end) return { overdueDays: 0, fine: 0 };
    const overdueDays = Math.max(0, Math.round((end.getTime() - due.getTime()) / 86400000));
    const rate = Math.max(0, Number(loan.finePerDay ?? profile.finePerDay) || 0);
    return { overdueDays, fine: overdueDays * rate };
  };

  const availability = (record, loans = [], profile = DEFAULT_PROFILE, issuedOverride = null) => {
    const total = Math.max(0, Number(record.copies) || 0);
    const issued = Number.isFinite(issuedOverride)
      ? Math.max(0, issuedOverride)
      : loans.filter((loan) => loan.bookKey === record.key && ["requested", "active"].includes(loan.status)).length;
    const available = Math.max(0, total - issued);
    let state = "available";
    if (record.referenceOnly) state = "reference";
    else if (!total || available <= 0) state = "out";
    else if (available <= Math.max(1, Math.ceil(total * 0.34))) state = "low";
    return { total, issued, available, state };
  };

  const availabilityLabel = (record, summary) => {
    if (record.referenceOnly) return "Reference only";
    if (!summary.total) return "Not on shelf";
    if (summary.available <= 0) return "All copies issued";
    if (summary.available === 1) return "1 copy on shelf";
    return `${summary.available} of ${summary.total} on shelf`;
  };

  const loanStatus = (loan, profile = DEFAULT_PROFILE, now = new Date()) => {
    if (!loan) return { key: "unknown", label: "Unknown" };
    if (loan.status === "active") {
      const { overdueDays, fine } = loanFine(loan, profile, now);
      if (overdueDays > 0) return { key: "overdue", label: `Overdue · ${overdueDays} ${overdueDays === 1 ? "day" : "days"} · ₹${fine}`, overdueDays, fine };
      return { key: "active", label: "On loan", overdueDays: 0, fine: 0 };
    }
    const labels = {
      requested: "Awaiting librarian approval",
      returned: "Returned",
      rejected: "Request declined",
      cancelled: "Cancelled"
    };
    const { overdueDays, fine } = loanFine(loan, profile, loan.returnedAt || now);
    return { key: loan.status || "unknown", label: labels[loan.status] || "Unknown", overdueDays, fine };
  };

  const sensitivePattern = /(password|passwd|pwd|otp|one[- ]time|cvv|card\s*number|credit\s*card|debit\s*card|\b\d{13,19}\b)/i;

  const validateRequest = ({ record, values, profile = DEFAULT_PROFILE, loans = [], userId = "", member = null }) => {
    const errors = {};
    const name = normalize(values.studentName);
    const erpId = normalize(values.erpId).toUpperCase();
    const email = normalize(values.email).toLowerCase();
    const purpose = normalize(values.purpose);
    const pickup = startOfDay(values.pickupDate);
    const today = startOfDay(new Date());
    const duration = Math.max(1, Math.round(Number(values.durationDays) || profile.defaultLoanDays));
    const needsErp = !member || !member.role || member.role === "college";

    if (!/^[A-Za-z][A-Za-z .'-]{2,49}$/.test(name)) errors.studentName = "Use 3–50 letters, spaces, apostrophes, dots or hyphens.";
    if (needsErp) {
      let pattern = null;
      try { pattern = new RegExp(profile.erpPattern); } catch { pattern = null; }
      if (!pattern || !pattern.test(erpId)) errors.erpId = `Enter your institution's ERP ID. ${profile.erpHint || ""}`.trim();
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = "Enter a valid email address.";
    if (!pickup) errors.pickupDate = "Choose a pickup date.";
    else if (pickup < today) errors.pickupDate = "Pickup cannot be in the past.";
    else if (pickup > addDays(today, 30)) errors.pickupDate = "Pickup must be within the next 30 days.";
    if (duration < 1 || duration > Math.max(1, Number(record.loanDays) || profile.defaultLoanDays)) {
      errors.durationDays = `Choose between 1 and ${record.loanDays || profile.defaultLoanDays} days.`;
    }
    if (record.referenceOnly) errors.book = "This title is reference-only. Ask the librarian for a desk pass.";
    const summary = availability(record, loans, profile);
    if (!record.referenceOnly && summary.available <= 0) errors.book = "All copies are currently issued. Place a request after a copy is returned.";
    const own = loans.filter((loan) => loan.userId === userId && ["requested", "active"].includes(loan.status));
    if (own.some((loan) => loan.bookKey === record.key)) errors.book = "You already have this title requested or on loan.";
    if (own.length >= (Number(profile.maxLoans) || 4)) errors.book = `You can hold at most ${profile.maxLoans || 4} academic books at once.`;
    if (sensitivePattern.test(`${name} ${erpId} ${purpose}`)) errors.purpose = "Do not enter passwords, OTPs or card numbers here.";
    return { ok: Object.keys(errors).length === 0, errors, values: { studentName: name, erpId, email, purpose, pickupDate: isoDate(pickup), durationDays: duration } };
  };

  const sanitizeBook = (values = {}, profile = DEFAULT_PROFILE) => {
    const title = normalize(values.title);
    const author = normalize(values.author);
    const category = SUBJECTS.some((subject) => subject.key === values.category) && values.category !== "all" ? values.category : "CSE";
    const format = ["physical", "digital", "both"].includes(values.format) ? values.format : "physical";
    const copies = Math.max(1, Math.min(99, Math.round(Number(values.copies) || 1)));
    const loanDays = Math.max(1, Math.min(90, Math.round(Number(values.loanDays) || profile.defaultLoanDays || 14)));
    const finePerDay = Math.max(0, Math.min(100, Math.round(Number(values.finePerDay) || 0)));
    const digitalUrl = normalize(values.digitalUrl);
    const errors = {};
    if (title.length < 2 || title.length > 160) errors.title = "Enter a title between 2 and 160 characters.";
    if (author.length < 2 || author.length > 140) errors.author = "Enter an author between 2 and 140 characters.";
    if (format !== "physical" && !/^https:\/\//i.test(digitalUrl) && !values.hasPdf) errors.digitalUrl = "Digital titles need an https link or an uploaded PDF.";
    if (values.isbn && !/^[0-9Xx -]{10,17}$/.test(normalize(values.isbn))) errors.isbn = "Use 10–17 digits, spaces or hyphens.";
    if (values.shelf && normalize(values.shelf).length > 24) errors.shelf = "Keep the shelf code under 24 characters.";
    if (normalize(values.summary).length > 700) errors.summary = "Keep the description under 700 characters.";
    return {
      ok: Object.keys(errors).length === 0,
      errors,
      book: {
        key: normalize(values.key) || `academic-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${Math.random().toString(16).slice(2, 6)}`,
        id: normalize(values.key) || undefined,
        source: "academic",
        collection: "Academic library",
        title,
        author,
        authors: author.split(/\s*&\s*|\s*,\s*/).filter(Boolean),
        edition: normalize(values.edition) || "Library edition",
        isbn: normalize(values.isbn),
        category,
        subject: normalize(values.subject) || category,
        shelf: normalize(values.shelf) || `${category.replace(/\s+/g, "").slice(0, 3).toUpperCase()}-NEW`,
        copies,
        loanDays,
        finePerDay,
        format,
        digitalUrl,
        digitalLabel: format === "physical" ? "" : "Open the digital edition",
        referenceOnly: Boolean(values.referenceOnly),
        pages: Math.max(0, Math.round(Number(values.pages) || 0)),
        summary: normalize(values.summary) || `A ${category} title added by the librarian.`,
        subjects: [normalize(values.subject) || category],
        languages: ["en"],
        language: "en",
        readingTracks: ["academic"],
        coverUrl: "",
        addedAt: new Date().toISOString()
      }
    };
  };

  /**
   * Join codes are compared without case; we show them uppercase so a
   * librarian can read one out over the phone without ambiguity.
   */
  const normalizeCode = (value) => normalize(value).toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30);

  const defaultRoleForKind = (kind) => {
    const text = String(kind || "").toLowerCase();
    if (text.includes("school")) return "school";
    if (text.includes("public")) return "public";
    return "college";
  };

  const validateJoin = ({ values = {}, profile = DEFAULT_PROFILE, user = null } = {}) => {
    const errors = {};
    const role = ["school", "college", "public"].includes(values.memberRole)
      ? values.memberRole
      : defaultRoleForKind(profile.kind);
    const name = normalize(values.studentName || user?.name);
    const email = normalize(values.email || user?.email).toLowerCase();
    const libraryCode = normalizeCode(values.libraryCode);
    const className = normalize(values.className);
    const section = normalize(values.section).toUpperCase().slice(0, 3);
    const branch = normalize(values.branch).slice(0, 50);
    const erpId = normalize(values.erpId).toUpperCase();
    const cardNumber = normalize(values.cardNumber).toUpperCase();

    if (!/^[A-Za-z][A-Za-z .'-]{2,49}$/.test(name)) errors.studentName = "Use 3–50 letters, spaces, apostrophes, dots or hyphens.";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.email = "Enter a valid email address.";
    if (!libraryCode) errors.libraryCode = "Enter the join code your librarian shared with you.";
    else if (libraryCode !== normalizeCode(profile.code)) errors.libraryCode = "That join code does not match this library. Ask the librarian for the current code.";

    if (role === "school") {
      if (!/^(?:[1-9]|1[0-2]|KG|LKG|UKG)$/i.test(className)) errors.className = "Enter a class from 1 to 12 (KG is allowed).";
      if (!/^[A-Z0-9]{1,3}$/.test(section)) errors.section = "Enter the section, for example A.";
    } else if (role === "college") {
      if (branch.length < 2) errors.branch = "Enter your branch or programme, for example CSE.";
      if (!/^[A-Z0-9]{1,3}$/.test(section)) errors.section = "Enter the section, for example A.";
      let pattern = null;
      try { pattern = new RegExp(profile.erpPattern); } catch { pattern = null; }
      if (!pattern || !pattern.test(erpId)) errors.erpId = `Enter your institution's ERP ID. ${profile.erpHint || ""}`.trim();
    } else {
      if (!/^[A-Z0-9-]{4,24}$/.test(cardNumber)) errors.cardNumber = "Enter the library card or membership number (4–24 letters or digits).";
    }

    return {
      ok: Object.keys(errors).length === 0,
      errors,
      values: {
        studentName: name,
        email,
        libraryCode,
        role,
        className: role === "school" ? className : "",
        section: role === "school" || role === "college" ? section : "",
        branch: role === "college" ? branch : "",
        erpId: role === "college" ? erpId : "",
        cardNumber: role === "public" ? cardNumber : "",
        remindersEnabled: values.remindersEnabled !== false && values.remindersEnabled !== "false"
      }
    };
  };

  const validateResource = (values = {}) => {
    const errors = {};
    const title = normalize(values.title);
    const type = RESOURCE_TYPES.some((item) => item.key === values.type) ? values.type : "other";
    const subject = normalize(values.subject).slice(0, 80);
    const description = normalize(values.description).slice(0, 500);
    const url = normalize(values.url);
    if (title.length < 2 || title.length > 160) errors.title = "Enter a title between 2 and 160 characters.";
    if (!url) errors.url = "Add an https link to the file or page.";
    else if (!/^https:\/\//i.test(url) && !/^assets\/[A-Za-z0-9/_.-]+$/i.test(url)) errors.url = "Use an https link, or an assets/ path supplied with the site.";
    return {
      ok: Object.keys(errors).length === 0,
      errors,
      resource: {
        title,
        type,
        subject: subject || "General",
        description,
        url,
        addedAt: new Date().toISOString()
      }
    };
  };

  /**
   * Compute the reminder emails that should go out today. A loan can produce
   * a same-day "borrowed" note, a note `reminderDaysBefore` before the due
   * date, a note on the due date, and an overdue/access-expired note. The
   * dedupe key keeps one copy of each note per loan per day.
   */
  const reminderCandidates = ({ loans = [], members = [], profile = DEFAULT_PROFILE, now = new Date() } = {}) => {
    const today = startOfDay(now);
    if (!today) return [];
    const todayKey = isoDate(today);
    const daysBefore = Math.max(1, Math.min(7, Number(profile.reminderDaysBefore) || 2));
    const activeMembers = new Map(
      (members || [])
        .filter((member) => member && member.userId && member.status !== "removed" && member.status !== "suspended")
        .map((member) => [member.userId, member])
    );
    const result = [];
    const push = (loan, member, kind, subject, lead) => {
      const key = `${loan.id}:${kind}:${todayKey}`;
      if (result.some((item) => item.key === key)) return;
      const due = isoDate(loan.dueAt);
      const body = [
        `Hello ${member.name || loan.studentName || "reader"},`,
        "",
        lead,
        "",
        `Book: ${loan.bookTitle || "Academic title"}`,
        `${loan.format === "digital" ? "Digital access ends" : "Return by"}: ${due || "date pending"}`,
        "",
        `Library: ${profile.name || "Academic library"} (${profile.code || ""})`,
        `Library desk: ${profile.contactEmail || "contact your librarian"}`,
        "",
        "You can turn these reminders off from your academic library membership card."
      ].join("\n");
      result.push({
        key,
        kind,
        loanId: loan.id,
        userId: member.userId,
        memberId: member.id || `member-${member.userId}`,
        name: member.name || loan.studentName || "Reader",
        email: member.email || loan.email || "",
        bookTitle: loan.bookTitle || "Academic title",
        dueAt: loan.dueAt || null,
        format: loan.format === "digital" ? "digital" : "physical",
        libraryCode: member.libraryCode || profile.code || "",
        subject,
        body
      });
    };

    loans.forEach((loan) => {
      if (!loan || loan.status !== "active" || loan.returnedAt) return;
      const member = activeMembers.get(loan.userId);
      if (!member || member.remindersEnabled === false) return;
      const due = startOfDay(loan.dueAt);
      if (!due) return;
      const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
      if (diff < 0) {
        push(loan, member, "overdue",
          loan.format === "digital" ? "Your digital access has expired" : "Your library book is overdue",
          loan.format === "digital"
            ? "Your access to this digital edition has ended. Borrow it again or contact the desk if you still need it."
            : "This loan is past its return date. Please return the copy and settle any fine at the desk.");
      } else if (diff === 0) {
        push(loan, member, "due-today",
          loan.format === "digital" ? "Your digital access ends today" : "Your library book is due today",
          loan.format === "digital"
            ? "Your access to this digital edition ends today."
            : "Please return this copy to the library today.");
      } else if (diff === daysBefore) {
        push(loan, member, "due-soon",
          loan.format === "digital" ? "Your digital access ends soon" : "Your library book is due soon",
          loan.format === "digital"
            ? `Your access to this digital edition ends in ${diff} ${diff === 1 ? "day" : "days"}.`
            : `This copy is due back in ${diff} ${diff === 1 ? "day" : "days"}.`);
      }
      if (loan.approvedAt && isoDate(loan.approvedAt) === todayKey) {
        push(loan, member, "borrowed",
          "A book was issued to you today",
          loan.format === "digital"
            ? "Your digital edition is ready. Access starts today and ends on the date below."
            : "This copy has been issued to you. Collect it from the shelf if you have not already.");
      }
    });
    return result;
  };

  window.LibraryAcademic = Object.freeze({
    subjects: SUBJECTS,
    books: BOOKS,
    resourceTypes: RESOURCE_TYPES,
    memberRoles: MEMBER_ROLES,
    defaultProfile: DEFAULT_PROFILE,
    normalizeCode,
    defaultRoleForKind,
    validateJoin,
    validateResource,
    reminderCandidates,
    normalize,
    matchesQuery,
    loanFine,
    availability,
    availabilityLabel,
    loanStatus,
    validateRequest,
    sanitizeBook,
    isoDate,
    addDays,
    startOfDay
  });
})();
