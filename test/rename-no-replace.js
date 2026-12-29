const test = require('brittle')
const { join, sep } = require('path')
const { writeFile, readFile, readdir, mkdir, link, symlink } = require('fs/promises')
const { isWindows } = require('which-runtime')

const { renameNoReplace, renameNoReplaceSync } = require('..')

const calls = {
  async: renameNoReplace,
  sync: (from, to) => new Promise((resolve) => resolve(renameNoReplaceSync(from, to)))
}

for (const [variant, rename] of Object.entries(calls)) {
  test(`rename to vacant path, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()

    await writeFile(join(dir, 'a'), 'a')

    t.is(await rename(join(dir, 'a'), join(dir, 'b')), undefined)

    t.alike(await readdir(dir), ['b'])
    t.is(await readFile(join(dir, 'b'), 'utf8'), 'a')
  })

  test(`rename to occupied path, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()

    await writeFile(join(dir, 'a'), 'a')
    await writeFile(join(dir, 'file'), 'b')
    await writeFile(join(dir, 'empty'), '')
    await mkdir(join(dir, 'directory'))
    await symlink('missing', join(dir, 'link'))

    for (const to of ['file', 'empty', 'directory', 'link']) {
      t.is(await code(rename(join(dir, 'a'), join(dir, to))), 'EEXIST', to)
    }

    t.alike((await readdir(dir)).sort(), ['a', 'directory', 'empty', 'file', 'link'])
    t.is(await readFile(join(dir, 'a'), 'utf8'), 'a')
    t.is(await readFile(join(dir, 'file'), 'utf8'), 'b')
    t.is(await readFile(join(dir, 'empty'), 'utf8'), '')
  })

  // An ordinary rename does nothing and succeeds if both paths are the same file.
  test(`rename to hard link of itself, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()

    await writeFile(join(dir, 'a'), 'a')
    await link(join(dir, 'a'), join(dir, 'b'))

    t.is(await code(rename(join(dir, 'a'), join(dir, 'b'))), 'EEXIST')
    t.is(await code(rename(join(dir, 'a'), join(dir, 'a'))), 'EEXIST')

    t.alike((await readdir(dir)).sort(), ['a', 'b'])
  })

  test(`rename missing file, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()

    t.is(await code(rename(join(dir, 'a'), join(dir, 'b'))), 'ENOENT')

    t.alike(await readdir(dir), [])
  })

  test(`rename directory into itself, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()

    await mkdir(join(dir, 'a'))

    t.is(await code(rename(join(dir, 'a'), join(dir, 'a', 'b'))), 'EINVAL')

    t.alike(await readdir(dir), ['a'])
  })

  test(`rename with long paths, ${variant}`, { skip: isWindows }, async (t) => {
    const dir = await t.tmp()
    const padding = `.${sep}`.repeat(200)

    await writeFile(join(dir, 'a'), 'a')

    await rename(dir + sep + padding + 'a', dir + sep + padding + 'b')

    t.alike(await readdir(dir), ['b'])
  })

  test(`rename with invalid paths, ${variant}`, async (t) => {
    const dir = await t.tmp()
    const a = join(dir, 'a')
    const b = join(dir, 'b')

    await writeFile(a, 'a')

    await t.exception.all(rename(a + '\0', b), TypeError)
    await t.exception.all(rename(a, b + '\0'), TypeError)
    await t.exception.all(rename(undefined, b), TypeError)
    await t.exception.all(rename(a, undefined), TypeError)

    t.alike(await readdir(dir), ['a'])
  })

  test(`rename is not supported, ${variant}`, { skip: !isWindows }, async (t) => {
    const dir = await t.tmp()

    await writeFile(join(dir, 'a'), 'a')

    t.is(await code(rename(join(dir, 'a'), join(dir, 'b'))), 'ENOSYS')

    t.alike(await readdir(dir), ['a'])
  })
}

test('rename concurrently to same path', { skip: isWindows }, async (t) => {
  const dir = await t.tmp()
  const names = Array.from({ length: 32 }, (_, i) => `${i}`)

  for (const name of names) await writeFile(join(dir, name), name)

  const codes = await Promise.all(
    names.map((name) => code(renameNoReplace(join(dir, name), join(dir, 'target'))))
  )

  const winner = names[codes.indexOf(null)]

  t.is(codes.filter((code) => code === null).length, 1)
  t.is(codes.filter((code) => code === 'EEXIST').length, names.length - 1)
  t.is(await readFile(join(dir, 'target'), 'utf8'), winner)
  t.alike(
    (await readdir(dir)).sort(),
    [...names.filter((name) => name !== winner), 'target'].sort()
  )
})

async function code(promise) {
  try {
    await promise
    return null
  } catch (err) {
    return err.code
  }
}
