/**
 * Google Apps Script用のメインファイル
 * すべてのコードをまとめてexports/requireを使わない形にする
 */

// === CONFIG ===
type EnvConfig = {
  GITHUB_TOKEN: string
  GITHUB_OWNER: string
  GITHUB_REPO: string
  SPREADSHEET_ID: string
}

function getEnv(): EnvConfig {
  const props = PropertiesService.getScriptProperties()

  const config: EnvConfig = {
    GITHUB_TOKEN: props.getProperty('GITHUB_TOKEN') ?? '',
    GITHUB_OWNER: props.getProperty('GITHUB_OWNER') ?? 'owner',
    GITHUB_REPO: props.getProperty('GITHUB_REPO') ?? 'repo',
    SPREADSHEET_ID: props.getProperty('SPREADSHEET_ID') ?? '',
  }

  if (!config.GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not set. Run setupEnvironment() first.')
  }

  if (!config.SPREADSHEET_ID) {
    throw new Error('SPREADSHEET_ID is not set. Run setupEnvironment() first.')
  }

  return config
}

function setupEnvironment(env: Partial<EnvConfig>): void {
  const props = PropertiesService.getScriptProperties()

  if (env.GITHUB_TOKEN) {
    props.setProperty('GITHUB_TOKEN', env.GITHUB_TOKEN)
  }

  if (env.GITHUB_OWNER) {
    props.setProperty('GITHUB_OWNER', env.GITHUB_OWNER)
  }

  if (env.GITHUB_REPO) {
    props.setProperty('GITHUB_REPO', env.GITHUB_REPO)
  }

  if (env.SPREADSHEET_ID) {
    props.setProperty('SPREADSHEET_ID', env.SPREADSHEET_ID)
  }

  console.log('Environment variables have been set successfully')
  console.log(
    'Set variables:',
    Object.keys(env).filter((k) => k !== 'GITHUB_TOKEN'),
  )
}

// NOTE: 初回実行する時に1度実行するとGoogleのクラウド上のプロジェクト固有のストレージに環境変数が保存される
// function initializeEnvironment() {
//   setupEnvironment({
//     GITHUB_TOKEN: 'ghp_your_actual_token_here',
//     GITHUB_OWNER: 'your-username',
//     GITHUB_REPO: 'your-repo',
//     SPREADSHEET_ID: 'your_spreadsheet_id',
//   })
// }

// === TYPES ===
interface GitHubIssue {
  number: number
  title: string
  state: 'open' | 'closed'
  labels: Array<{
    name: string
  }>
  assignees: Array<{
    login: string
  }>
  user: {
    login: string
  }
  comments: number
  milestone: {
    title: string
  } | null
  created_at: string
  updated_at: string
  url: string
  pull_request?: any
}

interface GitHubRepository {
  id: number
  name: string
  full_name: string
  description: string
  private: boolean
  open_issues_count: number
  created_at: string
  updated_at: string
  pushed_at: string
  default_branch: string
}

// === GITHUB CLIENT ===
class GitHubClient {
  private token: string
  private baseUrl = 'https://api.github.com'

  constructor(token: string) {
    this.token = token
  }

  public getRepoIssues(
    owner: string,
    repo: string,
    options: {
      state?: 'open' | 'closed' | 'all'
      since?: string
      labels?: string
      sort?: 'created' | 'updated' | 'comments'
      direction?: 'asc' | 'desc'
      per_page?: number
    } = {},
  ): GitHubIssue[] {
    const allIssues: GitHubIssue[] = []
    const params = {
      state: options.state || 'all',
      per_page: options.per_page || 100,
      sort: options.sort || 'updated',
      direction: options.direction || 'asc',
      ...(options.since && { since: options.since }),
      ...(options.labels && { labels: options.labels }),
    }

    let url: string | null = this.buildUrl(`/repos/${owner}/${repo}/issues`, params)

    while (url) {
      const response = this.makeRequest(url)
      const issues: GitHubIssue[] = response.data

      const filteredIssues = issues.filter((issue) => !issue.pull_request)
      allIssues.push(...filteredIssues)

      url = this.getNextPageUrl(response.headers)
    }

    return allIssues
  }

  public getRepository(owner: string, repo: string): GitHubRepository {
    const url = this.buildUrl(`/repos/${owner}/${repo}`)
    const response = this.makeRequest(url)
    return response.data
  }

  public testConnection(): boolean {
    try {
      const url = this.buildUrl('/user')
      const response = this.makeRequest(url)
      console.log(`Authenticated as: ${response.data.login}`)
      return true
    } catch (error) {
      console.error('GitHub connection test failed:', error)
      return false
    }
  }

  private makeRequest(url: string): { data: any; headers: { [key: string]: string } } {
    const options: GoogleAppsScript.URL_Fetch.URLFetchRequestOptions = {
      method: 'get',
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'gh-to-sheets',
      },
      muteHttpExceptions: true,
    }

    const response = UrlFetchApp.fetch(url, options)
    const responseCode = response.getResponseCode()

    if (responseCode === 401) {
      throw new Error('Authentication failed. Please check your GitHub token.')
    }

    if (responseCode === 403) {
      const headers = response.getHeaders() as { [key: string]: string }
      const rateLimitRemaining = headers['x-ratelimit-remaining']
      if (rateLimitRemaining === '0') {
        const resetTime = headers['x-ratelimit-reset']
        const resetDate = new Date(parseInt(resetTime) * 1000)
        throw new Error(`GitHub API rate limit exceeded. Resets at ${resetDate.toISOString()}`)
      }
      throw new Error('Access forbidden. Please check your token permissions.')
    }

    if (responseCode === 404) {
      throw new Error(`Resource not found: ${url}`)
    }

    if (responseCode >= 400) {
      throw new Error(`GitHub API error (${responseCode}): ${response.getContentText()}`)
    }

    return {
      data: JSON.parse(response.getContentText()),
      headers: response.getHeaders() as { [key: string]: string },
    }
  }

  private buildUrl(path: string, params: Record<string, any> = {}): string {
    const url = `${this.baseUrl}${path}`
    const queryParams = Object.keys(params)
      .filter((key) => params[key] !== undefined && params[key] !== null)
      .map((key) => `${key}=${encodeURIComponent(String(params[key]))}`)
      .join('&')

    return queryParams ? `${url}?${queryParams}` : url
  }

  private getNextPageUrl(headers: { [key: string]: string }): string | null {
    const linkHeader = headers['Link'] || headers['link']
    if (!linkHeader) return null

    const links = linkHeader.split(',')
    for (const link of links) {
      const match = link.match(/<([^>]+)>;\s*rel="next"/)
      if (match) {
        return match[1]
      }
    }

    return null
  }
}

// === SPREADSHEET CLIENT ===
class SpreadsheetClient {
  private spreadsheetId: string
  private spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet

  constructor(spreadsheetId: string) {
    this.spreadsheetId = spreadsheetId
    this.spreadsheet = SpreadsheetApp.openById(spreadsheetId)
  }

  public upsertIssues(sheetName: string, issues: GitHubIssue[]): void {
    const headers = [
      'number',
      'title',
      'state',
      'labels',
      'assignees',
      'author',
      'comments',
      'milestone',
      'created_at',
      'updated_at',
      'url',
    ]

    const sheet = this.getOrCreateSheet(sheetName, headers)
    const existingData = this.getExistingIssuesMap(sheet)

    const updates: Array<{ row: number; data: any[] }> = []
    const newRows: any[][] = []

    for (const issue of issues) {
      const rowData = this.mapIssueToRow(issue)
      const existingRowIndex = existingData.get(issue.number)

      if (existingRowIndex) {
        updates.push({ row: existingRowIndex, data: rowData })
      } else {
        newRows.push(rowData)
      }
    }

    if (updates.length > 0) {
      for (const update of updates) {
        sheet.getRange(update.row, 1, 1, update.data.length).setValues([update.data])
      }
      console.log(`Updated ${updates.length} existing issues`)
    }

    if (newRows.length > 0) {
      const startRow = sheet.getLastRow() + 1
      sheet.getRange(startRow, 1, newRows.length, newRows[0].length).setValues(newRows)
      console.log(`Added ${newRows.length} new issues`)
    }

    this.autoResizeColumns(sheet)
  }

  public getSheetUrl(sheetName: string): string {
    const sheet = this.spreadsheet.getSheetByName(sheetName)
    if (!sheet) {
      throw new Error(`Sheet not found: ${sheetName}`)
    }
    return `${this.spreadsheet.getUrl()}#gid=${sheet.getSheetId()}`
  }

  public getSpreadsheetUrl(): string {
    return this.spreadsheet.getUrl()
  }

  public clearSheetData(sheetName: string): void {
    const sheet = this.spreadsheet.getSheetByName(sheetName)
    if (!sheet) return

    const lastRow = sheet.getLastRow()
    if (lastRow > 1) {
      const lastColumn = sheet.getLastColumn()
      sheet.getRange(2, 1, lastRow - 1, lastColumn).clear()
      console.log(`Cleared ${lastRow - 1} rows from sheet: ${sheetName}`)
    }
  }

  public getSheetDataAsObjects<T = Record<string, any>>(sheetName: string): T[] {
    const sheet = this.spreadsheet.getSheetByName(sheetName)
    if (!sheet) return []

    const lastRow = sheet.getLastRow()
    if (lastRow <= 1) return []

    const lastColumn = sheet.getLastColumn()
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0] as string[]
    const data = sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues()

    return data.map((row) => {
      const obj: any = {}
      headers.forEach((header, index) => {
        obj[header] = row[index]
      })
      return obj
    })
  }

  public exportSheetAsCsv(sheetName: string): string {
    const sheet = this.spreadsheet.getSheetByName(sheetName)
    if (!sheet) return ''

    const lastRow = sheet.getLastRow()
    if (lastRow === 0) return ''

    const lastColumn = sheet.getLastColumn()
    const allData = sheet.getRange(1, 1, lastRow, lastColumn).getValues()

    return allData
      .map((row) =>
        row
          .map((cell) => {
            const value = String(cell)
            if (value.includes(',') || value.includes('"') || value.includes('\n')) {
              return `"${value.replace(/"/g, '""')}"`
            }
            return value
          })
          .join(','),
      )
      .join('\n')
  }

  private getOrCreateSheet(sheetName: string, headers?: string[]): GoogleAppsScript.Spreadsheet.Sheet {
    let sheet = this.spreadsheet.getSheetByName(sheetName)

    if (!sheet) {
      sheet = this.spreadsheet.insertSheet(sheetName)
      console.log(`Created new sheet: ${sheetName}`)

      if (headers && headers.length > 0) {
        this.setHeaders(sheet, headers)
      }
    }

    return sheet
  }

  private setHeaders(sheet: GoogleAppsScript.Spreadsheet.Sheet, headers: string[]): void {
    const headerRange = sheet.getRange(1, 1, 1, headers.length)
    headerRange.setValues([headers])
    headerRange.setFontWeight('bold')
    headerRange.setBackground('#f0f0f0')
    sheet.setFrozenRows(1)
  }

  private getExistingIssuesMap(sheet: GoogleAppsScript.Spreadsheet.Sheet): Map<number, number> {
    const existingNumbers = new Map<number, number>()
    const lastRow = sheet.getLastRow()

    if (lastRow > 1) {
      const numberColumn = sheet.getRange(2, 1, lastRow - 1, 1).getValues()
      numberColumn.forEach((row, index) => {
        const issueNumber = row[0] as number
        if (issueNumber) {
          existingNumbers.set(issueNumber, index + 2)
        }
      })
    }

    return existingNumbers
  }

  private mapIssueToRow(issue: GitHubIssue): any[] {
    return [
      issue.number,
      issue.title,
      issue.state,
      issue.labels.map((l) => l.name).join(', '),
      issue.assignees.map((a) => a.login).join(', '),
      issue.user.login,
      issue.comments,
      issue.milestone?.title || '',
      issue.created_at,
      issue.updated_at,
      issue.url,
    ]
  }

  private autoResizeColumns(sheet: GoogleAppsScript.Spreadsheet.Sheet): void {
    const lastColumn = sheet.getLastColumn()
    if (lastColumn > 0) {
      sheet.autoResizeColumns(1, lastColumn)
    }
  }
}

// === MAIN FUNCTIONS ===
function syncIssues(): void {
  try {
    const env = getEnv()
    const scriptProperties = PropertiesService.getScriptProperties()
    const sinceISO = scriptProperties.getProperty('SINCE_ISO') || ''

    console.log(`Starting sync. Since: ${sinceISO || 'beginning'}`)

    const githubClient = new GitHubClient(env.GITHUB_TOKEN)
    const issues = githubClient.getRepoIssues(env.GITHUB_OWNER, env.GITHUB_REPO, {
      state: 'all',
      since: sinceISO || undefined,
    })

    if (issues.length === 0) {
      console.log('No issues to sync')
      return
    }

    const spreadsheetClient = new SpreadsheetClient(env.SPREADSHEET_ID)
    spreadsheetClient.upsertIssues('Issues', issues)

    const maxUpdatedAt = issues.reduce((max, issue) => {
      return issue.updated_at > max ? issue.updated_at : max
    }, sinceISO)

    if (maxUpdatedAt) {
      scriptProperties.setProperty('SINCE_ISO', maxUpdatedAt)
      console.log(`Updated SINCE_ISO to: ${maxUpdatedAt}`)
    }

    console.log(`Sync completed. Processed ${issues.length} issues`)
  } catch (error) {
    console.error('Sync failed:', error)
    throw error
  }
}

function createTriggers(): void {
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === 'syncIssues') {
      ScriptApp.deleteTrigger(trigger)
    }
  })

  ScriptApp.newTrigger('syncIssues').timeBased().everyMinutes(15).create()
  console.log('Trigger created: syncIssues will run every 15 minutes')
}

function testConnection(): void {
  try {
    const env = getEnv()
    const githubClient = new GitHubClient(env.GITHUB_TOKEN)
    const spreadsheetClient = new SpreadsheetClient(env.SPREADSHEET_ID)

    if (!githubClient.testConnection()) {
      throw new Error('Failed to authenticate with GitHub')
    }

    const repo = githubClient.getRepository(env.GITHUB_OWNER, env.GITHUB_REPO)
    console.log(`✅ GitHub: Connected to ${repo.full_name}`)
    console.log(`Open Issues: ${repo.open_issues_count}`)

    const url = spreadsheetClient.getSpreadsheetUrl()
    console.log(`✅ Spreadsheet: ${url}`)

    console.log('✅ All connections successful')
  } catch (error) {
    console.error('Connection test failed:', error)
    throw error
  }
}

function setupGitHubToken(token: string): void {
  setupEnvironment({ GITHUB_TOKEN: token })
}

function getSyncStats(): void {
  try {
    const env = getEnv()
    const scriptProperties = PropertiesService.getScriptProperties()
    const spreadsheetClient = new SpreadsheetClient(env.SPREADSHEET_ID)

    const lastSync = scriptProperties.getProperty('SINCE_ISO')
    const issues = spreadsheetClient.getSheetDataAsObjects<any>('Issues')

    const openIssues = issues.filter((i) => i.state === 'open').length
    const closedIssues = issues.filter((i) => i.state === 'closed').length

    console.log('=== Sync Statistics ===')
    console.log(`Last Sync: ${lastSync || 'Never'}`)
    console.log(`Total Issues: ${issues.length}`)
    console.log(`Open Issues: ${openIssues}`)
    console.log(`Closed Issues: ${closedIssues}`)
    console.log(`Spreadsheet: ${spreadsheetClient.getSpreadsheetUrl()}`)
  } catch (error) {
    console.error('Failed to get stats:', error)
    throw error
  }
}

function clearSyncData(): void {
  try {
    const env = getEnv()
    const scriptProperties = PropertiesService.getScriptProperties()
    const spreadsheetClient = new SpreadsheetClient(env.SPREADSHEET_ID)

    spreadsheetClient.clearSheetData('Issues')
    scriptProperties.deleteProperty('SINCE_ISO')
    console.log('All sync data has been cleared')
  } catch (error) {
    console.error('Failed to clear data:', error)
    throw error
  }
}

function exportToCsv(): string {
  try {
    const env = getEnv()
    const spreadsheetClient = new SpreadsheetClient(env.SPREADSHEET_ID)
    return spreadsheetClient.exportSheetAsCsv('Issues')
  } catch (error) {
    console.error('Failed to export CSV:', error)
    throw error
  }
}
