import { expect, it } from 'vitest'
import { parseSourceInput } from '../../app/utils/sourceInput'

it('parses links, repository shorthand and skills add commands without executing shell text', () => {
  for (const prefix of ['npx skills add', 'npx -y skills add', 'pnpm dlx skills add', 'bunx skills add']) {
    expect(parseSourceInput(`${prefix} https://github.com/example/repository --skill media-use`)).toEqual({ source: 'https://github.com/example/repository', skill: 'media-use' })
    expect(parseSourceInput(`${prefix} example/repository`)).toEqual({ source: 'https://github.com/example/repository' })
  }
  expect(parseSourceInput('example/repository')).toEqual({ source: 'https://github.com/example/repository' })
  expect(parseSourceInput('https://skills.sh/example/repository/media-use')).toEqual({ source: 'https://skills.sh/example/repository/media-use' })
})

it('rejects local paths, foreign hosts, extra flags and shell metacharacters', () => {
  for (const input of ['C:\\downloads\\demo.skill', '/tmp/demo.zip', 'https://evil.test/repo', 'npx skills add example/repo --yes', 'npx skills add example/repo;echo', 'npx skills add example/repo $(echo x)', 'npx skills add example/repo --skill ../bad', 'npx skills add example/repo | sh', 'https://github.com/example/repo#x', 'https://github.com.evil.test/example/repo']) expect(() => parseSourceInput(input), input).toThrow()
})
