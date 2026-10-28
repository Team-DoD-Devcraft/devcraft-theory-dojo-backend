const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const Puzzle = require('../models/Puzzle');
const Progress = require('../models/Progress');

dotenv.config();

const coursesSeed = [
  {
    courseId: 'react-fundamentals',
    title: 'React Fundamentals',
    description: 'Master core reactive components, unidirectional props, virtual DOM and declarative state.',
    level: 'Beginner',
    totalLessons: 8,
    category: 'Frontend Development',
    icon: 'Atom',
  },
];

const lessonsSeed = [
  {
    lessonId: 1,
    courseId: 'react-fundamentals',
    title: 'Introduction',
    minutes: 2,
    order: 1,
    sections: [
      {
        sectionId: 'intro-react',
        title: 'What is React?',
        body: 'React is a declarative, component-based JavaScript library for building user interfaces created by Meta.',
        label: 'Concept',
        code: '// Declarative UI\nfunction Welcome() {\n  return <h1>Welcome to DevCraft!</h1>;\n}',
      },
    ],
  },
  {
    lessonId: 2,
    courseId: 'react-fundamentals',
    title: 'JSX basics',
    minutes: 3,
    order: 2,
    sections: [
      {
        sectionId: 'jsx-syntax',
        title: 'JavaScript XML',
        body: 'JSX allows you to write HTML elements in JavaScript and place them in the DOM without using createElement().',
        label: 'JSX.js',
        code: 'const element = <h1 className="greeting">Hello World</h1>;',
      },
    ],
  },
  {
    lessonId: 3,
    courseId: 'react-fundamentals',
    title: 'Your first component',
    minutes: 4,
    order: 3,
    sections: [
      {
        sectionId: 'first-comp',
        title: 'Functional Components',
        body: 'React components are regular JavaScript functions that return JSX markup.',
        label: 'Button.jsx',
        code: 'export default function PrimaryButton() {\n  return <button className="px-4 py-2">Click Me</button>;\n}',
      },
    ],
  },
  {
    lessonId: 4,
    courseId: 'react-fundamentals',
    title: 'Components and Props',
    minutes: 8,
    order: 4,
    sections: [
      {
        sectionId: 'what-are-props',
        title: 'What are props?',
        body: 'Props pass data from a parent component to a child component. Treat props as read-only.',
        label: 'Greeting.jsx',
        code: 'function Greeting({ name }) {\n  return <h2>Hello, {name}!</h2>;\n}\n\n// Usage\n<Greeting name="Kaushalya" />',
      },
      {
        sectionId: 'one-component',
        title: 'Component Composition',
        body: 'Components can refer to other components in their output. This allows you to build complex interfaces from small, reusable building blocks.',
        label: 'App.jsx',
        code: 'function App() {\n  return (\n    <main className="p-6">\n      <Greeting name="Developer" />\n    </main>\n  );\n}',
      },
    ],
    resources: [
      { resourceId: 'starter', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript', label: 'Lesson transcript', kind: 'transcript' },
    ],
  },
  {
    lessonId: 5,
    courseId: 'react-fundamentals',
    title: 'State and events',
    minutes: 6,
    order: 5,
  },
  {
    lessonId: 6,
    courseId: 'react-fundamentals',
    title: 'Handling user input',
    minutes: 5,
    order: 6,
  },
  {
    lessonId: 7,
    courseId: 'react-fundamentals',
    title: 'Lifting state up',
    minutes: 3,
    order: 7,
  },
  {
    lessonId: 8,
    courseId: 'react-fundamentals',
    title: 'Conditional rendering',
    minutes: 2,
    order: 8,
  },
];

const puzzlesSeed = [
  {
    puzzleId: 1,
    courseId: 'react-fundamentals',
    topic: 'Component basics',
    prompt: 'Name the parameter that receives props.',
    instruction: 'Fill in the function parameter so the body works.',
    fileName: 'Greeting.js',
    code: 'function Greeting(__BLANK__) {\n  return <h2>Hello, {props.name}!</h2>;\n}',
    answers: ['props'],
    hint: 'Look at how the body reads the data - the parameter needs the same name.',
    explanation: 'The body reads `props.name`, so the parameter must be called `props`.',
    xpReward: 25,
  },
  {
    puzzleId: 2,
    courseId: 'react-fundamentals',
    topic: 'Passing props',
    prompt: 'Pass a name to the Greeting component.',
    instruction: 'Use the string "Kaushalya" as the prop value.',
    fileName: 'App.js',
    code: 'function App() {\n  return (\n    <Greeting name={__BLANK__} />\n  );\n}',
    answers: ['"Kaushalya"', "'Kaushalya'"],
    hint: 'Text values in JavaScript need quotes around them.',
    explanation: 'Strings need quotes: `name={"Kaushalya"}`, or simply `name="Kaushalya"`.',
    xpReward: 25,
  },
  {
    puzzleId: 3,
    courseId: 'react-fundamentals',
    topic: 'Reading props',
    prompt: 'Display the name the parent passed in.',
    instruction: 'The parent renders <Greeting name="Kaushalya" />.',
    fileName: 'Greeting.js',
    code: 'function Greeting(props) {\n  return <h2>Hello, {__BLANK__}!</h2>;\n}',
    answers: ['props.name'],
    hint: 'Props arrive as one object. Read the key the parent used.',
    explanation: 'The parent passes a name prop, so read it with `props.name`.',
    xpReward: 25,
  },
  {
    puzzleId: 4,
    courseId: 'react-fundamentals',
    topic: 'Destructuring props',
    prompt: 'Destructure the name prop.',
    instruction: 'Unpack the name directly in the function parameters.',
    fileName: 'Greeting.js',
    code: 'function Greeting({ __BLANK__ }) {\n  return <h2>Hello, {name}!</h2>;\n}',
    answers: ['name'],
    hint: 'Type the exact property name you want to extract.',
    explanation: 'Destructuring pulls `name` straight out of the props object.',
    xpReward: 30,
  },
];

const seedDB = async () => {
  try {
    const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/devcraft_db';
    console.log(`[Seed] Connecting to MongoDB: ${mongoUri}`);
    await mongoose.connect(mongoUri);

    console.log('[Seed] Clearing existing collections for Theory Dojo...');
    await Course.deleteMany({ courseId: 'react-fundamentals' });
    await Lesson.deleteMany({ courseId: 'react-fundamentals' });
    await Puzzle.deleteMany({ courseId: 'react-fundamentals' });

    console.log('[Seed] Inserting Courses...');
    await Course.insertMany(coursesSeed);

    console.log('[Seed] Inserting Lessons...');
    await Lesson.insertMany(lessonsSeed);

    console.log('[Seed] Inserting Puzzles...');
    await Puzzle.insertMany(puzzlesSeed);

    console.log('[Seed] Database successfully populated with Theory Dojo curriculum!');
    process.exit(0);
  } catch (err) {
    console.error('[Seed Error]', err);
    process.exit(1);
  }
};

seedDB();
