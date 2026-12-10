// 紀錄 repo 由 scan-solver-logs 改名為 teacher-data：解密後轉成新名稱，舊的專屬連結與 key.json 照常可用。
export function dataRepoPath(repo) {
  const aliases = {
    'caxer/scan-solver-logs': 'caxer/teacher-data',
  };
  return aliases[repo] || repo;
}

export function normalizeDataCredentials(value) {
  if (!value || typeof value !== 'object') return value;
  if (value.github?.repo) return { ...value, github: { ...value.github, repo: dataRepoPath(value.github.repo) } };
  if (value.owner && value.repo) {
    const path = dataRepoPath(`${value.owner}/${value.repo}`);
    return { ...value, repo: path.slice(path.indexOf('/') + 1) };
  }
  return value;
}
