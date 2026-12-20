// Plain-text views of a GitHub Actions workflow, for tests that check YAML without a parser.

// Each job's text, keyed by job id. A comment between jobs ends up in the job above it.
export const jobsOf = (yml) =>
  Object.fromEntries(
    yml
      .split(/^jobs:$/m)[1]
      .split(/^ {2}(?=[\w-]+:$)/m)
      .filter((j) => j.trim() && !j.trim().startsWith('#'))
      .map((j) => [j.split(':')[0], j]),
  );

// Each step's text in a job, from after its `- ` marker.
export const stepsOf = (j) => j.split(/^ {6}- /m).slice(1);
