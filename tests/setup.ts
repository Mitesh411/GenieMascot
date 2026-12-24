/**
 * N-17: shared test setup. Registers jest-dom matchers (toBeInTheDocument, toHaveValue, ...)
 * and their types for the React Testing Library suites; node-environment suites are unaffected.
 */
import '@testing-library/jest-dom/vitest';
