#!/usr/bin/env node

const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const readline = require('readline')

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
})

function question(query) {
  return new Promise((resolve) => rl.question(query, resolve))
}

async function deploy() {
  console.log('🚀 GitHub Issues to Google Sheets - Deployment Script\n')

  // Check if .clasp.json exists and offer to create new project
  const claspPath = path.join(__dirname, '..', '.clasp.json')
  if (!fs.existsSync(claspPath)) {
    console.log('\n📝 No .clasp.json found. Creating new Google Apps Script project...')
    const createNew = await question('Create new GAS project? (y/n): ')
    if (createNew.toLowerCase() === 'y') {
      console.log('Creating new project...')
      execSync('clasp create --title "GitHub to Sheets" --type standalone', { stdio: 'inherit' })
    } else {
      console.log('Please create .clasp.json manually or run:')
      console.log('   clasp create --title "GitHub to Sheets" --type standalone')
      process.exit(1)
    }
  } else {
    console.log('✅ Using existing .clasp.json configuration')
  }


  try {
    // Build TypeScript (includes clean and copy appsscript.json)
    console.log('\n📦 Building TypeScript...')
    execSync('pnpm build', { stdio: 'inherit' })

    // Push to Google Apps Script
    console.log('⬆️  Pushing to Google Apps Script...')
    execSync('pnpm clasp push', { stdio: 'inherit' })

    // Generate setup code
    console.log('\n✅ Deployment successful!\n')
    console.log('📋 Next steps:')
    console.log('1. Open your Google Apps Script project:')
    console.log(`   pnpm clasp open`)
    console.log('\n2. Run this code in the Apps Script editor to set up environment variables:\n')

    console.log('```javascript')
    console.log('setupEnvironment({')
    console.log(`  GITHUB_TOKEN: 'your_github_token_here',`)
    console.log(`  GITHUB_OWNER: 'your_username_or_org',`)
    console.log(`  GITHUB_REPO: 'your_repository_name',`)
    console.log(`  SPREADSHEET_ID: 'your_spreadsheet_id'`)
    console.log('});')
    console.log('```')

    console.log('\n3. Test the connection:')
    console.log('```javascript')
    console.log('testConnection();')
    console.log('```')

    console.log('\n4. Set up automatic sync (runs every 15 minutes):')
    console.log('```javascript')
    console.log('createTriggers();')
    console.log('```')

    console.log('\n5. Or run manual sync:')
    console.log('```javascript')
    console.log('syncIssues();')
    console.log('```')
  } catch (error) {
    console.error('\n❌ Deployment failed:', error.message)
    process.exit(1)
  } finally {
    rl.close()
  }
}

deploy().catch(console.error)
