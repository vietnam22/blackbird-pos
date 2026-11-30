import { resetData } from './helpers.js'

// Seed the throwaway data folder before the test server first reads it
export default async function globalSetup() {
  resetData()
}
