import { render, screen } from '@testing-library/react';
import ServantsList from '@/react/screens/servants-list';

const longName = 'مينا عاطف يوسف جرجس عبد المسيح';

describe('ServantRow', () => {
  it('shows the whole name (not cut) with the Sunday school and servants meeting counts', () => {
    render(
      <ServantsList
        rows={[{ name: longName, grade: 'سنة أولى ابتدائي', registered: true, sunday: 4, meeting: 2 }]}
        onOpen={() => undefined}
      />,
    );
    const name = screen.getByText(longName);
    expect(name.className).not.toContain('truncate');
    expect(screen.getByText('⛪ مدارس الأحد')).toBeInTheDocument();
    expect(screen.getByText('👥 اجتماع الخدام')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('names the status being counted while the attended / absent / excused filter is on', () => {
    render(
      <ServantsList
        rows={[{ name: longName, grade: '', registered: false, sunday: 1, meeting: 0, metric: { label: 'غاب', tone: 'absent' } }]}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByText('⛪ مدارس الأحد · غاب')).toBeInTheDocument();
    expect(screen.getByText('👥 اجتماع الخدام · غاب')).toBeInTheDocument();
  });
});
