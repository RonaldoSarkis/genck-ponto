export interface Empresa {
  id: string;
  razaoSocial: string;
  nomeFantasia?: string | null;
  cnpj: string;
  endereco?: string | null;
  departamentos: Array<{ id: string; nome: string }>;
  _count: { colaboradores: number };
}

export interface HorarioDia {
  diaSemana: number;
  folga: boolean;
  entrada1?: string | null;
  saida1?: string | null;
  entrada2?: string | null;
  saida2?: string | null;
}

export interface Horario {
  id: string;
  nome: string;
  toleranciaMinutos: number;
  dias: HorarioDia[];
  _count: { colaboradores: number };
}

export interface Colaborador {
  id: string;
  nome: string;
  cpf: string;
  pis?: string | null;
  matricula?: string | null;
  admissao: string;
  ativo: boolean;
  empresa: { razaoSocial: string };
  horario?: { nome: string } | null;
  departamento?: { nome: string } | null;
}
