const os = require('os');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const Puzzle = require('../models/Puzzle');
const { syncCounterFloor } = require('../models/Counter');
const { invalidateCatalogCache } = require('../utils/catalogCache');

if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
}

const coursesSeed = [
  {
    courseId: 'react-fundamentals',
    title: 'React Fundamentals',
    description:
      'Master core reactive components, unidirectional props, virtual DOM and declarative state.',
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
    level: 'Beginner',
    minutes: 2,
    order: 1,
    glyph: '<>',
    tone: 'success',
    sections: [
      {
        sectionId: 'intro-react',
        title: 'What is React?',
        body: 'React is a declarative, component-based JavaScript library for building user interfaces.',
        label: 'Welcome.jsx',
        code: 'function Welcome() {\n  return <h1>Welcome to Theory Dojo!</h1>;\n}',
      },
      {
        sectionId: 'declarative-ui',
        title: 'Declarative UI',
        body: 'Instead of manually updating the DOM step by step, you describe what the UI should look like for a given state.',
        label: 'App.jsx',
        code: 'export default function App() {\n  return <Welcome />;\n}',
      },
    ],
    keyTakeaway: 'Build UIs out of small, declarative components.',
    learningOutcomes: [
      'Understand why React uses components',
      'Recognize declarative UI syntax',
      'Render a basic React component',
    ],
    resources: [
      { resourceId: 'starter-1', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-1', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'Welcome to React! React breaks complex interfaces into small, reusable JavaScript components that describe what the UI should look like for any state.',
      segments: [
        {
          sec: 0,
          text: 'Welcome to React! Every React interface is built as a tree of small components.',
        },
        {
          sec: 5,
          text: 'A component is a JavaScript function whose name starts with a capital letter and returns JSX.',
        },
        {
          sec: 10,
          text: 'Declarative rendering lets React update the DOM efficiently whenever data changes.',
        },
      ],
    },
    video: {
      title: 'Welcome to React',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption:
        'A quick tour of declarative components and why React organizes interfaces as trees.',
      code: 'function Welcome() {\n  return <h1>Welcome!</h1>;\n}',
      captions: [
        'React breaks interfaces into small reusable building blocks.',
        'Each component returns JSX describing what appears on screen.',
      ],
      markers: [
        { sec: 5, label: 'Checkpoint · Component basics', checkpoint: true },
        { sec: 10, label: 'Declarative rendering' },
      ],
      checkpoints: [
        {
          sec: 5,
          prompt: 'Complete the function keyword to define a React component.',
          label: 'Welcome.jsx',
          code: '__BLANK__ Welcome() {\n  return <h1>Hello!</h1>;\n}',
          answers: ['function'],
          explanation: 'A React component can be written as a standard JavaScript function.',
        },
      ],
    },
  },
  {
    lessonId: 2,
    courseId: 'react-fundamentals',
    title: 'JSX basics',
    level: 'Beginner',
    minutes: 3,
    order: 2,
    glyph: '<>',
    tone: 'tip',
    sections: [
      {
        sectionId: 'jsx-syntax',
        title: 'Writing markup with JSX',
        body: 'JSX lets you write HTML-like markup directly inside JavaScript files and embed dynamic values with curly braces.',
        label: 'Greeting.jsx',
        code: 'const user = "Developer";\nconst heading = <h1 className="title">Hello, {user}</h1>;',
      },
    ],
    keyTakeaway: 'Use className in JSX and curly braces {} to embed JavaScript expressions.',
    learningOutcomes: [
      'Embed expressions in JSX with curly braces',
      'Use className instead of HTML class',
    ],
    resources: [
      { resourceId: 'starter-2', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-2', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'JSX looks like HTML inside JavaScript. Curly braces embed dynamic JS expressions, and HTML attributes like class become camelCase className.',
      segments: [
        { sec: 0, text: 'JSX lets you write UI markup directly inside your JavaScript modules.' },
        {
          sec: 6,
          text: 'Use className instead of class because class is a reserved JavaScript keyword.',
        },
      ],
    },
    video: {
      title: 'JSX Rules and Expressions',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption: 'See how JSX compiles to JavaScript and uses curly braces for dynamic expressions.',
      code: 'const name = "React";\nconst el = <h2 className="hero">Hi {name}</h2>;',
      captions: [
        'Curly braces let you evaluate JavaScript inside JSX.',
        'Attributes in JSX use camelCase like className.',
      ],
      markers: [{ sec: 6, label: 'Checkpoint · JSX attributes', checkpoint: true }],
      checkpoints: [
        {
          sec: 6,
          prompt: 'Fill in the JSX attribute used for CSS classes.',
          label: 'Badge.jsx',
          code: '<span __BLANK__="badge">Active</span>',
          answers: ['className'],
          explanation: 'JSX uses className because class is a reserved keyword in JavaScript.',
        },
      ],
    },
  },
  {
    lessonId: 3,
    courseId: 'react-fundamentals',
    title: 'Your first component',
    level: 'Beginner',
    minutes: 4,
    order: 3,
    glyph: 'JS',
    tone: 'violet',
    sections: [
      {
        sectionId: 'first-comp',
        title: 'Capitalized component names',
        body: 'React component names must always start with a capital letter so JSX knows they are custom components rather than built-in HTML tags.',
        label: 'Button.jsx',
        code: 'export default function PrimaryButton() {\n  return <button>Click me</button>;\n}',
      },
    ],
    keyTakeaway: 'Component names must start with an uppercase letter.',
    learningOutcomes: ['Export and import custom components', 'Follow React capitalization rules'],
    resources: [
      { resourceId: 'starter-3', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-3', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'A React component is a capitalized function that returns JSX. Exporting components allows you to compose pages out of small building blocks.',
      segments: [
        {
          sec: 0,
          text: 'Always capitalize custom component names so React distinguishes them from HTML elements.',
        },
        { sec: 6, text: 'Use return inside your component function to output JSX elements.' },
      ],
    },
    video: {
      title: 'Creating Reusable Components',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
      durationSeconds: 60,
      startSec: 0,
      caption: 'Build, export, and nest your first React UI component.',
      code: 'function Card() {\n  return <section>Card content</section>;\n}',
      captions: [
        'Every React component is a JavaScript function returning markup.',
        'Start component names with a capital letter.',
      ],
      markers: [{ sec: 6, label: 'Checkpoint · Return JSX', checkpoint: true }],
      checkpoints: [
        {
          sec: 6,
          prompt: 'Complete the statement to output JSX from a component.',
          label: 'Card.jsx',
          code: 'function Card() {\n  __BLANK__ <div>Card</div>;\n}',
          answers: ['return'],
          explanation: 'A component function must return JSX elements.',
        },
      ],
    },
  },
  {
    lessonId: 4,
    courseId: 'react-fundamentals',
    title: 'Components and Props',
    level: 'Beginner',
    minutes: 8,
    order: 4,
    glyph: '</>',
    tone: 'primary',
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
        title: 'One component, many outputs',
        body: 'Because the data comes from outside, the same component renders different content every time you use it.',
        label: 'App.jsx',
        code: '<Greeting name="Kaushalya" />\n<Greeting name="Nimal" />\n<Greeting name="Ayesha" />',
      },
      {
        sectionId: 'read-only',
        title: 'Props are read-only',
        body: 'A component should never change its own props. When a value needs to change over time, that is a job for state — coming up in lesson 5.',
        label: 'Greeting.jsx',
        code: 'function Greeting({ name }) {\n  name = "Someone else"; // Avoid this\n  return <h2>Hello, {name}!</h2>;\n}',
      },
    ],
    keyTakeaway: 'Reuse one component with different data.',
    learningOutcomes: [
      'What components are and why they are useful',
      'How to pass data using props',
      'Use props to make components reusable',
      'Common patterns and gotchas',
    ],
    resources: [
      { resourceId: 'starter-4', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-4', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'Props flow downward from parent to child components as a read-only object. Passing different props lets one component display different user data.',
      segments: [
        {
          sec: 0,
          text: 'Parent components pass data down to children through attributes called props.',
        },
        { sec: 5, text: 'React bundles those attributes into a single props parameter object.' },
        {
          sec: 11,
          text: 'Treat props as strictly read-only inside the receiving child component.',
        },
      ],
    },
    video: {
      title: 'Passing data with props',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption: 'Learn how to pass and display props in a reusable component.',
      code: 'function Greeting({ name }) {\n  return (\n    <h1>Hello, {name}!</h1>\n  );\n}\n\nexport default function App() {\n  return <Greeting name="Kaushalya" />;\n}',
      captions: [
        'The parent decides what data to pass down.',
        'Here, App passes the name "Kaushalya" to Greeting.',
        'Greeting reads it and renders it inside the heading.',
        'Change the prop, and the output changes with it.',
      ],
      markers: [
        { sec: 5, label: 'Checkpoint · Props parameter', checkpoint: true },
        { sec: 11, label: 'Checkpoint · Reading props', checkpoint: true },
      ],
      checkpoints: [
        {
          sec: 5,
          prompt: 'Name the parameter that receives data in a React component.',
          label: 'Greeting.js',
          code: 'function Greeting(__BLANK__) {\n  return <h2>Hello, {props.name}!</h2>;\n}',
          answers: ['props'],
          explanation: 'React passes data into the function as an object named props.',
        },
        {
          sec: 11,
          prompt: 'Complete the code to display the name prop.',
          label: 'Missing property',
          code: 'function Greeting(props) {\n  return <h2>Hello, {props.__BLANK__}</h2>;\n}',
          answers: ['name'],
          explanation: 'Props are accessed as properties on the props object.',
        },
      ],
    },
  },
  {
    lessonId: 5,
    courseId: 'react-fundamentals',
    title: 'State and events',
    level: 'Intermediate',
    minutes: 6,
    order: 5,
    glyph: '[ ]',
    tone: 'primary',
    sections: [
      {
        sectionId: 'use-state',
        title: 'Adding component state',
        body: 'State lets components remember changing values across renders using the useState hook.',
        label: 'Counter.jsx',
        code: 'import { useState } from "react";\n\nfunction Counter() {\n  const [count, setCount] = useState(0);\n  return <button onClick={() => setCount(count + 1)}>{count}</button>;\n}',
      },
    ],
    keyTakeaway: 'Never mutate state directly; always call the setter function.',
    learningOutcomes: ['Declare state with useState', 'Attach event handlers in JSX'],
    resources: [
      { resourceId: 'starter-5', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-5', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'Unlike props, component state changes over time. Calling useState returns the current value and an updater function that triggers a re-render.',
      segments: [
        {
          sec: 0,
          text: 'Use state whenever data in a component changes from clicks, typing, or API responses.',
        },
        {
          sec: 5,
          text: 'Call useState with an initial value and update state only via its setter function.',
        },
      ],
    },
    video: {
      title: 'State & Event Handlers',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyBlazes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption: 'Trigger UI re-renders safely with useState and event handlers.',
      code: 'const [count, setCount] = useState(0);',
      captions: ['Call the state setter to trigger a new render.'],
      markers: [{ sec: 5, label: 'Checkpoint · useState hook', checkpoint: true }],
      checkpoints: [
        {
          sec: 5,
          prompt: 'Fill in the hook name used to create local state.',
          label: 'Counter.jsx',
          code: 'const [count, setCount] = __BLANK__(0);',
          answers: ['useState'],
          explanation: 'useState declares a reactive state variable and its updater function.',
        },
      ],
    },
  },
  {
    lessonId: 6,
    courseId: 'react-fundamentals',
    title: 'Handling user input',
    level: 'Intermediate',
    minutes: 5,
    order: 6,
    glyph: '{ }',
    tone: 'tip',
    sections: [
      {
        sectionId: 'controlled-input',
        title: 'Controlled inputs',
        body: 'Tie an input element value directly to React state and update it inside onChange.',
        label: 'SearchBox.jsx',
        code: '<input value={text} onChange={(e) => setText(e.target.value)} />',
      },
    ],
    keyTakeaway: 'Controlled inputs keep form values synced with React state.',
    learningOutcomes: ['Bind input value and onChange', 'Read event.target.value'],
    resources: [
      { resourceId: 'starter-6', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-6', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'In controlled inputs, React state is the single source of truth. Bind value to state and update it inside the onChange handler using e.target.value.',
      segments: [
        {
          sec: 0,
          text: 'Controlled form inputs synchronize DOM values directly with React component state.',
        },
        {
          sec: 8,
          text: 'Read event.target.value inside onChange so validation and live filtering stay predictable.',
        },
      ],
    },
    video: {
      title: 'Controlled Form Inputs',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption: 'Manage live user typing with controlled inputs.',
      code: '<input value={text} onChange={(e) => setText(e.target.value)} />',
      markers: [],
      checkpoints: [],
    },
  },
  {
    lessonId: 7,
    courseId: 'react-fundamentals',
    title: 'Lifting state up',
    level: 'Advanced',
    minutes: 3,
    order: 7,
    glyph: '↑',
    tone: 'violet',
    sections: [
      {
        sectionId: 'shared-state',
        title: 'Sharing state between siblings',
        body: 'Move state to the closest common parent component and pass state values and callbacks down as props.',
        label: 'Parent.jsx',
        code: 'function Parent() {\n  const [selected, setSelected] = useState(1);\n  return <Child active={selected} onSelect={setSelected} />;\n}',
      },
    ],
    keyTakeaway: 'Keep one single source of truth in the nearest common ancestor.',
    learningOutcomes: ['Lift shared state to a parent component'],
    resources: [
      { resourceId: 'starter-7', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-7', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'When two sibling components need to stay in sync, lift their shared state up to the closest common parent component and pass callbacks down as props.',
      segments: [
        {
          sec: 0,
          text: 'Duplicating state across sibling components quickly causes out-of-sync bugs.',
        },
        {
          sec: 8,
          text: 'Move shared state to the parent component and pass setter callbacks down via props.',
        },
      ],
    },
    video: {
      title: 'Single Source of Truth',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      durationSeconds: 15,
      startSec: 0,
      caption: 'Synchronize sibling components by lifting shared state up.',
      markers: [],
      checkpoints: [],
    },
  },
  {
    lessonId: 8,
    courseId: 'react-fundamentals',
    title: 'Conditional rendering',
    level: 'Advanced',
    minutes: 2,
    order: 8,
    glyph: '?:',
    tone: 'success',
    sections: [
      {
        sectionId: 'cond-render',
        title: 'Ternary and logical AND',
        body: 'Use standard JavaScript conditions such as if statements, ternary operators (? :), and && inside JSX.',
        label: 'Status.jsx',
        code: '{isReady ? <span>Ready</span> : <span>Loading</span>}',
      },
    ],
    keyTakeaway: 'React renders conditionally using plain JavaScript expressions.',
    learningOutcomes: ['Render JSX conditionally with ternary and && operators'],
    resources: [
      { resourceId: 'starter-8', label: 'Starter code', kind: 'code' },
      { resourceId: 'transcript-8', label: 'Lesson transcript', kind: 'transcript' },
    ],
    transcript: {
      text: 'React conditional rendering uses standard JavaScript expressions: ternary operators (? :) for either-or branches and && when rendering an optional element.',
      segments: [
        {
          sec: 0,
          text: 'Inside JSX curly braces, ternary expressions cleanly switch between loading and ready states.',
        },
        {
          sec: 10,
          text: 'Be careful with falsy numbers like 0 when using && — prefer explicit booleans.',
        },
      ],
    },
    video: {
      title: 'Conditional JSX Patterns',
      url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
      durationSeconds: 60,
      startSec: 0,
      caption: 'Show or hide UI elements cleanly based on state.',
      markers: [],
      checkpoints: [],
    },
  },
];

const puzzlesSeed = [
  // Lesson 1 Puzzle
  {
    puzzleId: 101,
    courseId: 'react-fundamentals',
    lessonId: 1,
    order: 1,
    topic: 'Component definition',
    prompt: 'Declare the Welcome component function.',
    instruction: 'Use the standard JavaScript keyword to define the function.',
    fileName: 'Welcome.js',
    code: '__BLANK__ Welcome() {\n  return <h1>Hello!</h1>;\n}',
    answers: ['function'],
    hint: 'Components can be declared using a standard JS function keyword.',
    explanation: 'A function component starts with `function`.',
    xpReward: 25,
  },
  // Lesson 2 Puzzle
  {
    puzzleId: 201,
    courseId: 'react-fundamentals',
    lessonId: 2,
    order: 1,
    topic: 'JSX attributes',
    prompt: 'Apply a CSS class to a JSX element.',
    instruction: 'Use the React JSX attribute for HTML classes.',
    fileName: 'Badge.js',
    code: 'function Badge() {\n  return <span __BLANK__="pill">New</span>;\n}',
    answers: ['className'],
    hint: 'Use camelCase instead of the HTML class attribute.',
    explanation: 'In JSX, CSS classes are passed via `className`.',
    xpReward: 25,
  },
  // Lesson 3 Puzzle
  {
    puzzleId: 301,
    courseId: 'react-fundamentals',
    lessonId: 3,
    order: 1,
    topic: 'Returning JSX',
    prompt: 'Return the button element from the component.',
    instruction: 'Fill in the keyword that outputs the JSX.',
    fileName: 'Button.js',
    code: 'function PrimaryButton() {\n  __BLANK__ <button>Click</button>;\n}',
    answers: ['return'],
    hint: 'Functions output their JSX using this keyword.',
    explanation: 'Components must `return` the JSX markup to render.',
    xpReward: 25,
  },
  // Lesson 4 Puzzles (5-question full Props puzzle set)
  {
    puzzleId: 1,
    courseId: 'react-fundamentals',
    lessonId: 4,
    order: 1,
    topic: 'Component basics',
    prompt: 'Name the parameter that receives props.',
    instruction: 'Fill in the function parameter so the body works.',
    fileName: 'Greeting.js',
    code: 'function Greeting(__BLANK__) {\n  return <h2>Hello, {props.name}!</h2>;\n}',
    answers: ['props'],
    hint: 'Look at how the body reads the data — the parameter needs the same name.',
    explanation: 'The body reads `props.name`, so the parameter must be called `props`.',
    xpReward: 25,
  },
  {
    puzzleId: 2,
    courseId: 'react-fundamentals',
    lessonId: 4,
    order: 2,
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
    lessonId: 4,
    order: 3,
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
    lessonId: 4,
    order: 4,
    topic: 'Destructuring props',
    prompt: 'Destructure the name prop.',
    instruction: 'Pull name out of props right in the parameter list.',
    fileName: 'Greeting.js',
    code: 'function Greeting({ __BLANK__ }) {\n  return <h2>Hello, {name}!</h2>;\n}',
    answers: ['name'],
    hint: 'The name inside the braces must match the variable used in the body.',
    explanation: 'Writing `{ name }` pulls `props.name` into a variable called `name`.',
    xpReward: 30,
  },
  {
    puzzleId: 5,
    courseId: 'react-fundamentals',
    lessonId: 4,
    order: 5,
    topic: 'Default props',
    prompt: 'Give the label prop a default value.',
    instruction: 'Use "Click me" when no label is passed.',
    fileName: 'Button.js',
    code: 'function Button({ label = __BLANK__ }) {\n  return <button>{label}</button>;\n}',
    answers: ['"Click me"', "'Click me'"],
    hint: 'A default value is just a normal JavaScript value — strings still need quotes.',
    explanation: 'Defaults use normal JavaScript values, so the string needs quotes: `"Click me"`.',
    xpReward: 30,
  },
  // Lessons 5-8 Puzzles
  {
    puzzleId: 501,
    courseId: 'react-fundamentals',
    lessonId: 5,
    order: 1,
    topic: 'useState hook',
    prompt: 'Initialize counter state to 0.',
    instruction: 'Call the React state hook with initial value 0.',
    fileName: 'Counter.js',
    code: 'const [count, setCount] = __BLANK__(0);',
    answers: ['useState'],
    hint: 'Which React hook creates reactive component state?',
    explanation: '`useState(0)` initializes `count` to `0` and provides `setCount`.',
    xpReward: 25,
  },
  {
    puzzleId: 601,
    courseId: 'react-fundamentals',
    lessonId: 6,
    order: 1,
    topic: 'Controlled inputs',
    prompt: 'Bind the input element to state.',
    instruction: 'Pass the text variable to the input prop.',
    fileName: 'Search.js',
    code: '<input __BLANK__={text} onChange={(e) => setText(e.target.value)} />',
    answers: ['value'],
    hint: 'Standard HTML attribute for an input current text.',
    explanation: 'Controlled inputs synchronize via the `value` prop.',
    xpReward: 25,
  },
  {
    puzzleId: 701,
    courseId: 'react-fundamentals',
    lessonId: 7,
    order: 1,
    topic: 'Lifting state up',
    prompt: 'Pass the state updater callback down as a prop.',
    instruction: 'Pass setSelected into the onSelect prop.',
    fileName: 'Parent.js',
    code: '<Child active={selected} onSelect={__BLANK__} />',
    answers: ['setSelected'],
    hint: 'Pass the setter function name without calling it.',
    explanation: 'Passing `setSelected` lets the child notify the parent to update state.',
    xpReward: 25,
  },
  {
    puzzleId: 801,
    courseId: 'react-fundamentals',
    lessonId: 8,
    order: 1,
    topic: 'Conditional rendering',
    prompt: 'Render Ready only when isReady is true using logical AND.',
    instruction: 'Fill in the logical operator between the condition and JSX.',
    fileName: 'Status.js',
    code: '{isReady __BLANK__ <span>Ready</span>}',
    answers: ['&&'],
    hint: 'JavaScript short-circuit operator that evaluates the right side when the left is true.',
    explanation: 'Using `&&` renders the JSX only when `isReady` is truthy.',
    xpReward: 25,
  },
];

async function upsertStarterCurriculum() {
  // Safe, idempotent upserts — never wipes user Progress or PuzzleAttempts
  await Course.bulkWrite(
    coursesSeed.map((c) => ({
      updateOne: {
        filter: { courseId: c.courseId },
        update: {
          $set: c,
          $setOnInsert: { isArchived: false, archivedAt: null },
        },
        upsert: true,
      },
    }))
  );

  await Lesson.bulkWrite(
    lessonsSeed.map((l) => ({
      updateOne: {
        filter: { lessonId: l.lessonId },
        update: {
          $set: l,
          $setOnInsert: { isArchived: false, archivedAt: null },
        },
        upsert: true,
      },
    }))
  );
  invalidateCatalogCache();

  await Puzzle.bulkWrite(
    puzzlesSeed.map((p) => ({
      updateOne: {
        filter: { puzzleId: p.puzzleId },
        update: {
          $set: p,
          $setOnInsert: { isArchived: false, archivedAt: null },
        },
        upsert: true,
      },
    }))
  );

  await Promise.all([
    Course.updateMany(
      { isArchived: { $exists: false } },
      { $set: { isArchived: false, archivedAt: null } }
    ),
    Lesson.updateMany(
      { isArchived: { $exists: false } },
      { $set: { isArchived: false, archivedAt: null } }
    ),
    Puzzle.updateMany(
      { isArchived: { $exists: false } },
      { $set: { isArchived: false, archivedAt: null } }
    ),
  ]);

  const [highestLesson, highestPuzzle] = await Promise.all([
    Lesson.findOne().sort({ lessonId: -1 }).select('lessonId'),
    Puzzle.findOne().sort({ puzzleId: -1 }).select('puzzleId'),
  ]);

  const maxLessonFloor = Math.max(
    highestLesson?.lessonId || 0,
    ...lessonsSeed.map((l) => l.lessonId)
  );
  const maxPuzzleFloor = Math.max(
    highestPuzzle?.puzzleId || 0,
    ...puzzlesSeed.map((p) => p.puzzleId)
  );

  await Promise.all([
    syncCounterFloor('lessonId', maxLessonFloor),
    syncCounterFloor('puzzleId', maxPuzzleFloor),
  ]);

  return { maxLessonFloor, maxPuzzleFloor };
}

const seedDB = async () => {
  const envName = (process.env.NODE_ENV || 'development').trim().toLowerCase();
  if (
    (envName === 'production' || envName === 'staging') &&
    process.env.ALLOW_PROD_SEED !== 'true'
  ) {
    console.error(`[Seed Error] Refusing to run seed script in ${envName} environment.`);
    process.exit(1);
  }

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('[Seed Error] MONGO_URI is not defined in .env');
    process.exit(1);
  }

  try {
    console.log('[Seed] Connecting to MongoDB...');
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000, runtimeAdapters: { os } });
    console.log(`[Seed] Connected to database: ${mongoose.connection.name}`);

    const { maxLessonFloor, maxPuzzleFloor } = await upsertStarterCurriculum();

    console.log(
      `[Seed] Upserted ${coursesSeed.length} course, ${lessonsSeed.length} lessons, and ${puzzlesSeed.length} puzzles cleanly (counters synced: lessonId>=${maxLessonFloor}, puzzleId>=${maxPuzzleFloor}).`
    );
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('[Seed Error]', err);
    process.exit(1);
  }
};

if (require.main === module) {
  seedDB();
}

module.exports = {
  coursesSeed,
  lessonsSeed,
  puzzlesSeed,
  upsertStarterCurriculum,
};
