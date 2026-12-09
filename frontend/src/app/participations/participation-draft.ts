import type { Work } from './participation-api';

export function draftIssue(work: Work) {
  const items = 'participation-items';
  const fields = 'participation-fields';
  const checklist = 'participation-checklist';
  const events = 'participation-events';
  const submitted = work.items.filter(item => item.submitted);

  if ((submitted.length || work.stage === 'SUBMITTED' || work.stage === 'FOLLOWING') && !work.sentAt) {
    return { section: fields, message: 'Informe a data e a hora do envio da proposta.' } as const;
  }
  if (work.sentAt && !submitted.length) {
    return { section: items, message: 'Marque pelo menos um item incluído no envio da proposta.' } as const;
  }
  if (work.stage === 'CLOSED') {
    if (submitted.some(item => !item.outcome)) {
      return { section: items, message: 'Informe o desfecho dos itens enviados para encerrar a participação.' } as const;
    }
    if (!submitted.length && !work.closeReason?.trim()) {
      return { section: fields, message: 'Informe o motivo do encerramento.' } as const;
    }
  }
  if (work.tasks.some(task => !task.title.trim() || !webLink(task.link))) {
    return { section: checklist, message: 'Preencha os títulos das tarefas e use links HTTP ou HTTPS.' } as const;
  }
  if (work.items.some(item => !item.label.trim())) {
    return { section: items, message: 'Preencha o nome dos itens e lotes.' } as const;
  }
  if (work.events.some(event => !event.title.trim() || !webLink(event.link))) {
    return { section: events, message: 'Preencha os títulos dos registros e use links HTTP ou HTTPS.' } as const;
  }
  return null;
}

function webLink(link: string | null): boolean {
  return !link?.trim() || /^https?:\/\/[^\s/]+[^\s]*$/.test(link);
}
